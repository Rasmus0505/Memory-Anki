from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.infrastructure.llm import GeminiUpstreamError, OpenAICompatibleError
from memory_anki.modules.quiz.application.ai_remediation_cleanup import (
    clear_ai_remediation_questions,
    summarize_ai_remediation_questions,
)
from memory_anki.modules.quiz.application.ai_remediation_generation import (
    generate_blueprint,
    generate_remediation,
)
from memory_anki.modules.quiz.application.learning_loop import (
    attach_probe_signals_to_serialized_questions,
    build_mastery_profile,
    record_attempt_event,
    review_and_store_question_quality,
)
from memory_anki.modules.quiz.application.node_binding import (
    apply_quiz_node_binding_preview,
    auto_bind_palace_questions_by_text,
    list_palace_node_bindings,
    list_question_node_bindings,
    mutate_quiz_node_bindings,
    search_mindmap_nodes,
)
from memory_anki.modules.quiz.application.practice_progress import (
    clear_practice_progress,
    read_practice_progress,
    upsert_practice_progress,
)
from memory_anki.modules.quiz.application.question_mutation_commands import (
    batch_create_chapter_questions_command,
    batch_create_palace_questions_command,
    create_question_command,
    record_choice_attempt_command,
)
from memory_anki.modules.quiz.application.question_schema import serialize_question_rows
from memory_anki.modules.quiz.application.questions.queries import list_question_rows_by_ids
from memory_anki.modules.quiz.application.service import (
    PalaceQuizNotFoundError,
    PalaceQuizValidationError,
    batch_delete_questions,
    dedupe_chapter_questions,
    dedupe_palace_questions,
    delete_question,
    list_aggregated_questions,
    list_chapter_questions,
    list_questions,
    list_trash_questions,
    permanent_delete_question,
    purge_trash_questions,
    reset_question_attempts,
    restore_question,
    set_question_marked,
    update_question,
)
from memory_anki.modules.quiz.application.wrong_attempt_history import recent_wrong_attempts
from memory_anki.modules.quiz.application.wrong_questions_service import (
    get_wrong_questions,
)
from memory_anki.modules.settings.api import SettingsAiRuntimeProvider
from memory_anki.platform.application import open_mutation_replay
from memory_anki.platform.persistence import (
    SqlAlchemyMutationResponseStore,
    SqlAlchemyUnitOfWork,
)

router = APIRouter(tags=["palace_quiz"])


def _raise_http_error(error: Exception) -> None:
    if isinstance(error, PalaceQuizNotFoundError):
        raise HTTPException(status_code=404, detail=str(error)) from error
    if isinstance(error, PalaceQuizValidationError):
        raise HTTPException(status_code=400, detail=str(error)) from error
    raise error


@router.get("/palaces/{palace_id}/quiz-questions")
def api_list_palace_quiz_questions(
    palace_id: int,
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    s: Session = Depends(session_dep),
):
    try:
        items = list_questions(s, palace_id)
        if limit is None:
            return {"items": items}
        return {
            "items": items[offset : offset + limit],
            "total": len(items),
            "limit": limit,
            "offset": offset,
        }
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/by-ids")
def api_list_palace_quiz_questions_by_ids(
    data: dict | None = Body(default=None),
    s: Session = Depends(session_dep),
):
    payload = data or {}
    raw_ids = payload.get("question_ids") if isinstance(payload, dict) else None
    if not isinstance(raw_ids, list):
        raise HTTPException(status_code=400, detail="question_ids 必须是列表。")
    try:
        ids = [int(value) for value in raw_ids]
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="question_ids 必须是整数列表。") from None
    try:
        rows = list_question_rows_by_ids(s, question_ids=ids)
        serialized = attach_probe_signals_to_serialized_questions(s, serialize_question_rows(rows))
        return {"items": serialized, "item_count": len(rows)}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-questions/dedupe")
def api_dedupe_palace_quiz_questions(palace_id: int, s: Session = Depends(session_dep)):
    try:
        deduped_count = dedupe_palace_questions(s, palace_id)
        return {"ok": True, "deduped_count": deduped_count}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/palaces/{palace_id}/aggregated-quiz-questions")
def api_list_aggregated_palace_quiz_questions(
    palace_id: int,
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    s: Session = Depends(session_dep),
):
    try:
        items = list_aggregated_questions(s, palace_id)
        if limit is None:
            return {"items": items}
        return {
            "items": items[offset : offset + limit],
            "total": len(items),
            "limit": limit,
            "offset": offset,
        }
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/chapters/{chapter_id}/quiz-questions")
def api_list_chapter_quiz_questions(chapter_id: int, s: Session = Depends(session_dep)):
    try:
        return {"items": list_chapter_questions(s, chapter_id)}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/chapters/{chapter_id}/quiz-questions/dedupe")
def api_dedupe_chapter_quiz_questions(chapter_id: int, s: Session = Depends(session_dep)):
    try:
        deduped_count = dedupe_chapter_questions(s, chapter_id)
        return {"ok": True, "deduped_count": deduped_count}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-questions")
def api_create_palace_quiz_question(
    palace_id: int,
    data: dict,
    request: Request,
    s: Session = Depends(session_dep),
):
    mutation = open_mutation_replay(SqlAlchemyMutationResponseStore(s), request.headers)
    existing_response = mutation.existing()
    if existing_response is not None:
        return existing_response
    try:
        response = create_question_command(
            s,
            palace_id,
            data,
            uow=SqlAlchemyUnitOfWork(s),
            before_commit=mutation.save,
        )
        return response
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-questions/batch")
def api_batch_create_palace_quiz_questions(
    palace_id: int,
    data: dict,
    request: Request,
    s: Session = Depends(session_dep),
):
    mutation = open_mutation_replay(SqlAlchemyMutationResponseStore(s), request.headers)
    existing_response = mutation.existing()
    if existing_response is not None:
        return existing_response
    try:
        response = batch_create_palace_questions_command(
            s,
            palace_id,
            data,
            uow=SqlAlchemyUnitOfWork(s),
            before_commit=mutation.save,
        )
        return response
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/chapters/{chapter_id}/quiz-questions/batch")
def api_batch_create_chapter_quiz_questions(
    chapter_id: int,
    data: dict,
    request: Request,
    s: Session = Depends(session_dep),
):
    mutation = open_mutation_replay(SqlAlchemyMutationResponseStore(s), request.headers)
    existing_response = mutation.existing()
    if existing_response is not None:
        return existing_response
    try:
        response = batch_create_chapter_questions_command(
            s,
            chapter_id,
            data,
            uow=SqlAlchemyUnitOfWork(s),
            before_commit=mutation.save,
        )
        return response
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.put("/palace-quiz-questions/{question_id}")
def api_update_palace_quiz_question(
    question_id: int,
    data: dict,
    s: Session = Depends(session_dep),
):
    try:
        item = update_question(s, question_id, data)
        return {"item": item}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.delete("/palace-quiz-questions/{question_id}")
def api_delete_palace_quiz_question(question_id: int, s: Session = Depends(session_dep)):
    try:
        delete_question(s, question_id)
        return {"ok": True}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/{question_id}/restore")
def api_restore_palace_quiz_question(question_id: int, s: Session = Depends(session_dep)):
    try:
        item = restore_question(s, question_id)
        return {"item": item}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.delete("/palace-quiz-questions/{question_id}/permanent")
def api_permanently_delete_palace_quiz_question(question_id: int, s: Session = Depends(session_dep)):
    try:
        permanent_delete_question(s, question_id)
        return {"ok": True}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/trash/purge")
def api_purge_palace_quiz_trash(s: Session = Depends(session_dep)):
    try:
        purged_count = purge_trash_questions(s)
        return {"ok": True, "purged_count": purged_count}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/batch-delete")
def api_batch_delete_palace_quiz_questions(data: dict, s: Session = Depends(session_dep)):
    try:
        question_ids = data.get("question_ids") if isinstance(data, dict) else None
        deleted_count = batch_delete_questions(
            s,
            question_ids if isinstance(question_ids, list) else [],
        )
        return {"ok": True, "deleted_count": deleted_count}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/palace-quiz-questions/ai-remediation/summary")
def api_ai_remediation_summary(
    palace_ids: str | None = Query(default=None),
    s: Session = Depends(session_dep),
):
    parsed_ids: list[int] = []
    if palace_ids:
        for part in palace_ids.split(","):
            part = part.strip()
            if part.isdigit() and int(part) > 0:
                parsed_ids.append(int(part))
    try:
        return summarize_ai_remediation_questions(s, palace_ids=parsed_ids or None)
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/ai-remediation/clear")
def api_clear_ai_remediation_questions(
    data: dict | None = Body(default=None),
    s: Session = Depends(session_dep),
):
    payload = data if isinstance(data, dict) else {}
    scope = str(payload.get("scope") or "all")
    raw_ids = payload.get("palace_ids")
    parsed_ids = (
        [int(item) for item in raw_ids if isinstance(item, int) and item > 0]
        if isinstance(raw_ids, list)
        else None
    )
    try:
        return clear_ai_remediation_questions(s, scope=scope, palace_ids=parsed_ids)
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/quiz/practice-progress")
def api_read_quiz_practice_progress(s: Session = Depends(session_dep)):
    return read_practice_progress(s)


@router.put("/quiz/practice-progress")
def api_upsert_quiz_practice_progress(data: dict | None = Body(default=None), s: Session = Depends(session_dep)):
    payload = data if isinstance(data, dict) else {}
    items = payload.get("items")
    return upsert_practice_progress(s, items if isinstance(items, list) else [])


@router.post("/quiz/practice-progress/clear")
def api_clear_quiz_practice_progress(data: dict | None = Body(default=None), s: Session = Depends(session_dep)):
    payload = data if isinstance(data, dict) else {}
    palace_ids = payload.get("palace_ids")
    question_ids = payload.get("question_ids")
    return clear_practice_progress(
        s,
        clear_all=bool(payload.get("all")),
        palace_ids=palace_ids if isinstance(palace_ids, list) else [],
        question_ids=question_ids if isinstance(question_ids, list) else [],
        cleared_at=str(payload.get("cleared_at") or ""),
    )


@router.post("/palace-quiz-questions/reset-attempts")
def api_reset_palace_quiz_question_attempts(data: dict, s: Session = Depends(session_dep)):
    try:
        question_ids = data.get("question_ids") if isinstance(data, dict) else None
        reset_count = reset_question_attempts(
            s,
            question_ids if isinstance(question_ids, list) else [],
        )
        return {"ok": True, "reset_count": reset_count}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/palace-quiz-questions/wrong")
def api_wrong_questions(
    limit: int = Query(default=200, ge=1, le=500),
    s: Session = Depends(session_dep),
):
    return get_wrong_questions(s, limit)


@router.get("/palace-quiz-questions/trash")
def api_palace_quiz_trash(
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    s: Session = Depends(session_dep),
):
    return list_trash_questions(s, limit=limit, offset=offset)


@router.get("/palace-quiz-questions/review-queue")
def api_quiz_review_queue(
    palace_id: int | None = None,
    limit: int = 100,
    s: Session = Depends(session_dep),
):
    del palace_id, limit, s
    return {"items": []}


@router.post("/palace-quiz-questions/{question_id}/quality-review")
def api_review_quiz_question_quality(question_id: int, s: Session = Depends(session_dep)):
    try:
        return review_and_store_question_quality(s, question_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/palace-quiz-questions/{question_id}/lifecycle")
def api_transition_quiz_question(question_id: int, data: dict, s: Session = Depends(session_dep)):
    del question_id, data, s
    raise HTTPException(status_code=410, detail="题目不再区分发布状态。")


@router.post("/palace-quiz-attempt-events")
def api_record_quiz_attempt_event(data: dict, s: Session = Depends(session_dep)):
    item = record_attempt_event(s, data)
    response: dict[str, object] = {"item": item}
    if bool(data.get("update_question_stats")):
        qid = item.get("question_id")
        if isinstance(qid, int) and qid > 0:
            rows = list_question_rows_by_ids(s, question_ids=[qid])
            if rows:
                serialized = attach_probe_signals_to_serialized_questions(
                    s, serialize_question_rows(rows)
                )
                response["question"] = serialized[0]
    return response


@router.get("/palace-quiz-mastery")
def api_quiz_mastery_profile(
    palace_id: int | None = None,
    limit: int = 100,
    s: Session = Depends(session_dep),
):
    return {"items": build_mastery_profile(s, palace_id=palace_id, limit=limit)}


@router.post("/palace-quiz-questions/{question_id}/mark")
def api_set_palace_quiz_question_mark(
    question_id: int,
    data: dict,
    s: Session = Depends(session_dep),
):
    try:
        raw_marked = data.get("marked") if isinstance(data, dict) else None
        if not isinstance(raw_marked, bool):
            raise PalaceQuizValidationError("marked must be true or false")
        item = set_question_marked(s, question_id, raw_marked)
        return {"item": item}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palace-quiz-questions/{question_id}/choice-attempts")
def api_record_choice_attempt(
    question_id: int,
    data: dict,
    request: Request,
    s: Session = Depends(session_dep),
):
    mutation = open_mutation_replay(SqlAlchemyMutationResponseStore(s), request.headers)
    existing_response = mutation.existing()
    if existing_response is not None:
        return existing_response
    try:
        raw_ids = data.get("selected_option_ids")
        selected: str | list[str]
        if isinstance(raw_ids, list):
            selected = [str(item) for item in raw_ids]
        else:
            selected = str(data.get("selected_option_id") or "")
        raw_duration = data.get("duration_ms")
        duration_ms = (
            max(0, int(raw_duration))
            if isinstance(raw_duration, int | float) and not isinstance(raw_duration, bool)
            else None
        )
        result = record_choice_attempt_command(
            s,
            question_id,
            selected,
            duration_ms=duration_ms,
            uow=SqlAlchemyUnitOfWork(s),
            before_commit=mutation.save,
        )
        question_payload = result.get("question") if isinstance(result, dict) else None
        if isinstance(question_payload, dict):
            attach_probe_signals_to_serialized_questions(s, [question_payload])
        return result
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/palaces/{palace_id}/quiz-node-bindings")
def api_list_palace_quiz_node_bindings(
    palace_id: int,
    s: Session = Depends(session_dep),
):
    try:
        items = list_palace_node_bindings(s, palace_id)
        return {"items": items, "item_count": len(items)}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/palace-quiz-questions/{question_id}/node-bindings")
def api_list_question_node_bindings(
    question_id: int,
    s: Session = Depends(session_dep),
):
    try:
        items = list_question_node_bindings(s, question_id)
        return {"question_id": question_id, "items": items, "item_count": len(items)}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.get("/quiz-node-search")
def api_search_quiz_mindmap_nodes(
    q: str = "",
    palace_id: int | None = None,
    limit: int = 30,
    s: Session = Depends(session_dep),
):
    try:
        items = search_mindmap_nodes(s, query=q, palace_id=palace_id, limit=limit)
        return {"query": q, "items": items, "item_count": len(items)}
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-node-bindings/auto-bind-text")
def api_auto_bind_palace_quiz_node_bindings(
    palace_id: int,
    data: dict | None = None,
    s: Session = Depends(session_dep),
):
    """Deterministic text-overlap binder for bulk fill (used by data backfill)."""
    payload = data or {}
    try:
        return auto_bind_palace_questions_by_text(
            s,
            palace_id=palace_id,
            fill_unbound_only=bool(payload.get("fill_unbound_only", True)),
            max_nodes_per_question=int(payload.get("max_nodes_per_question") or 3),
        )
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-node-bindings/apply")
def api_apply_palace_quiz_node_bindings(
    palace_id: int,
    data: dict | None = None,
    s: Session = Depends(session_dep),
):
    payload = data or {}
    merge_mode = str(payload.get("merge_mode") or "replace_all").strip()
    if merge_mode not in {"replace_all", "fill_unbound"}:
        raise HTTPException(status_code=400, detail="merge_mode 仅支持 replace_all 或 fill_unbound。")
    bindings = payload.get("bindings")
    if not isinstance(bindings, list):
        raise HTTPException(status_code=400, detail="bindings 必须是列表。")
    accepted = payload.get("accepted_edges")
    if accepted is not None and not isinstance(accepted, list):
        raise HTTPException(status_code=400, detail="accepted_edges 必须是列表。")
    try:
        return apply_quiz_node_binding_preview(
            s,
            palace_id=palace_id,
            merge_mode=merge_mode,  # type: ignore[arg-type]
            bindings=bindings,
            operation_id=str(payload.get("operation_id") or "") or None,
            accepted_edges=accepted if isinstance(accepted, list) else None,
        )
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/palaces/{palace_id}/quiz-node-bindings/mutate")
def api_mutate_palace_quiz_node_bindings(
    palace_id: int,
    data: dict | None = None,
    s: Session = Depends(session_dep),
):
    """Manually add/remove question↔node bindings without AI."""
    payload = data or {}
    add = payload.get("add") or []
    remove = payload.get("remove") or []
    if not isinstance(add, list) or not isinstance(remove, list):
        raise HTTPException(status_code=400, detail="add / remove 必须是列表。")
    if not add and not remove:
        raise HTTPException(status_code=400, detail="至少需要一条 add 或 remove。")
    try:
        return mutate_quiz_node_bindings(
            s,
            palace_id=palace_id,
            add=add,
            remove=remove,
        )
    except Exception as exc:  # pragma: no cover - centralized HTTP mapping
        _raise_http_error(exc)


@router.post("/quiz-remediation/generate")
def api_generate_remediation(data: dict = Body(...), s: Session = Depends(session_dep)):
    def _release_db() -> None:
        s.rollback()
        s.close()

    try:
        text = generate_remediation(
            SettingsAiRuntimeProvider(s), prompt=str(data.get("prompt") or ""),
            reasoning_effort=data.get("reasoning_effort"),
            route=(data.get("ai_options") or {}).get("route") if isinstance(data.get("ai_options"), dict) else None,
            release_db=_release_db,
        )
        return {"text": text}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except OpenAICompatibleError as exc:
        # Never surface provider response bodies or credentials to the browser.
        raise HTTPException(status_code=502, detail="AI 生成失败，请检查模型配置后重试。") from exc


@router.post("/quiz-remediation/blueprint")
def api_remediation_blueprint(data: dict = Body(...), s: Session = Depends(session_dep)):
    """出题前的命题蓝图：考哪几个点、怎么问、干扰项从哪来。"""
    def _release_db() -> None:
        s.rollback()
        s.close()

    try:
        text = generate_blueprint(
            SettingsAiRuntimeProvider(s), prompt=str(data.get("prompt") or ""),
            reasoning_effort=data.get("reasoning_effort"),
            route=(data.get("ai_options") or {}).get("route") if isinstance(data.get("ai_options"), dict) else None,
            release_db=_release_db,
        )
        return {"text": text}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except OpenAICompatibleError as exc:
        # Never surface provider response bodies or credentials to the browser.
        raise HTTPException(status_code=502, detail="AI 生成失败，请检查模型配置后重试。") from exc


@router.post("/quiz-remediation/wrong-history")
def api_remediation_wrong_history(data: dict = Body(...), s: Session = Depends(session_dep)):
    """这些题最近几次做错的记录（新的在前），出题时给 AI 当上下文。"""
    raw = data.get("question_ids")
    ids = [int(q) for q in raw if isinstance(q, int | str) and str(q).lstrip("-").isdigit()] if isinstance(raw, list) else []
    limit = data.get("limit_per_question")
    per_question = int(limit) if isinstance(limit, int) else 3
    history = recent_wrong_attempts(s, question_ids=ids, limit_per_question=max(1, min(per_question, 10)))
    return {"history": {str(k): v for k, v in history.items()}}
