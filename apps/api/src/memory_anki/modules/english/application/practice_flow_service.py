from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

from memory_anki.core import config as core_config
from memory_anki.core.time import iso_utc_now, local_day
from memory_anki.modules.english.application.cloze_corpus import load_cloze_corpus
from memory_anki.modules.english.domain.errors import EnglishCourseError
from memory_anki.modules.english.domain.practice_flow import (
    PRACTICE_SCHEMA,
    adapt_cloze_corpus_to_passages,
    build_external_ai_prompt_pack,
    compute_error_layer_stats,
    default_demo_passages,
    extract_json_payload,
    normalize_imported_passage,
    parse_external_ai_import,
    schedule_next_review,
)

STORE_RELATIVE = Path("english-practice") / "store.json"
_STORE_LOCK = threading.RLock()


def practice_store_path() -> Path:
    return core_config.LEARNING_DIR / STORE_RELATIVE


def _empty_store() -> dict[str, Any]:
    return {
        "schema": PRACTICE_SCHEMA,
        "customPassages": [],
        "attempts": {},
        "reviewPool": [],
    }


def _load_store(store_path: Path | None = None) -> dict[str, Any]:
    target = store_path or practice_store_path()
    if not target.is_file():
        return _empty_store()
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return _empty_store()
    if not isinstance(data, dict):
        return _empty_store()
    return {
        "schema": PRACTICE_SCHEMA,
        "customPassages": list(data.get("customPassages") or []),
        "attempts": dict(data.get("attempts") or {}),
        "reviewPool": list(data.get("reviewPool") or []),
    }


def _save_store(store: dict[str, Any], store_path: Path | None = None) -> None:
    target = store_path or practice_store_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, target)


def _all_passages(store: dict[str, Any], *, cloze_corpus_path: Path | None = None) -> list[dict[str, Any]]:
    by_id: dict[str, dict[str, Any]] = {}

    for cloze_passage in adapt_cloze_corpus_to_passages(load_cloze_corpus(cloze_corpus_path)):
        by_id[cloze_passage["id"]] = cloze_passage

    has_real_reading = False
    for custom in store.get("customPassages") or []:
        if isinstance(custom, dict) and custom.get("id"):
            by_id[str(custom["id"])] = custom
            if custom.get("kind") == "reading" and not custom.get("isDemo"):
                has_real_reading = True

    if not has_real_reading:
        for demo in default_demo_passages():
            by_id.setdefault(demo["id"], demo)

    slot_rank = {"完形": 0, "Text 1": 1, "Text 2": 2, "Text 3": 3, "Text 4": 4}
    return sorted(
        by_id.values(),
        key=lambda p: (
            0 if not p.get("isDemo") else 1,
            -int(p.get("year") or 0),
            slot_rank.get(str(p.get("slot") or ""), 9),
            str(p.get("id") or ""),
        ),
    )


def _default_attempt(passage_id: str) -> dict[str, Any]:
    return {
        "passageId": passage_id,
        "gradingMode": "submit_all",
        "graded": False,
        "answers": {},
        "elapsedMs": 0,
        "textMarks": [],
        "questionMarks": {},
        "remediationRounds": [],
        "mastered": False,
        "attemptHistory": [],
        "updatedAt": None,
    }


def _summarize_passage(passage: dict[str, Any], attempt: dict[str, Any] | None) -> dict[str, Any]:
    questions = passage.get("questions") or []
    total = len(questions)
    att = attempt or {}
    answers = att.get("answers") or {}
    answered = sum(1 for q in questions if q["id"] in answers and answers[q["id"]])
    correct = sum(
        1
        for q in questions
        if q["id"] in answers and str(answers[q["id"]]).upper() == str(q["answer"]).upper()
    )
    graded = bool(att.get("graded"))
    mastered = bool(att.get("mastered"))
    wrong_count = (answered - correct) if graded else 0
    active_marks = [
        m for m in (att.get("textMarks") or [])
        if isinstance(m, dict) and not m.get("archivedFromPriorRun")
    ]
    mark_count = len(active_marks)
    rounds = att.get("remediationRounds") or []
    latest_round = rounds[-1] if rounds else None

    if mastered or (graded and wrong_count == 0 and answered == total and total > 0):
        status = "mastered"
    elif graded and (wrong_count > 0 or mark_count > 0):
        status = "needs_remediation"
    elif answered > 0:
        status = "in_progress"
    else:
        status = "unstarted"

    return {
        "id": passage["id"],
        "year": passage["year"],
        "kind": passage["kind"],
        "slot": passage["slot"],
        "title": passage["title"],
        "isDemo": bool(passage.get("isDemo", False)),
        "sourceLabel": passage.get("sourceLabel") or "",
        "questionCount": total,
        "answeredCount": answered,
        "correctCount": correct if graded else 0,
        "wrongCount": wrong_count,
        "markCount": mark_count,
        "elapsedMs": int(att.get("elapsedMs") or 0),
        "graded": graded,
        "mastered": mastered,
        "status": status,
        "remediationCount": len(rounds),
        "latestRoundPassed": bool(latest_round.get("passed")) if isinstance(latest_round, dict) else False,
        "historyCount": len(att.get("attemptHistory") or []),
        "updatedAt": att.get("updatedAt"),
    }


def get_practice_overview(
    *,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        attempts = store.get("attempts") or {}
        summaries = [_summarize_passage(p, attempts.get(p["id"])) for p in passages]

        # Recommend continuing in_progress / needs_remediation first, then next unstarted.
        next_passage = (
            next((s for s in summaries if s["status"] in ("in_progress", "needs_remediation")), None)
            or next((s for s in summaries if s["status"] == "unstarted"), None)
            or (summaries[0] if summaries else None)
        )

        today_iso = local_day().isoformat()
        review_pool = store.get("reviewPool") or []
        due_items = [item for item in review_pool if str(item.get("dueDate") or "") <= today_iso]

        years_map: dict[int, list[dict[str, Any]]] = {}
        for summary in summaries:
            years_map.setdefault(int(summary["year"]), []).append(summary)

        year_groups = [
            {"year": yr, "passages": items}
            for yr, items in sorted(years_map.items(), key=lambda pair: -pair[0])
        ]

        return {
            "schema": PRACTICE_SCHEMA,
            "nextPassage": next_passage,
            "dueReviewCount": len(due_items),
            "totalReviewCount": len(review_pool),
            "yearGroups": year_groups,
            "errorLayerStats": compute_error_layer_stats(attempts),
            "totalPassages": len(summaries),
            "masteredPassages": sum(1 for s in summaries if s["status"] == "mastered"),
        }


def get_passage_detail(
    passage_id: str,
    *,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")
        attempt = store.get("attempts", {}).get(passage_id) or _default_attempt(passage_id)
        return {
            "passage": passage,
            "attempt": attempt,
            "summary": _summarize_passage(passage, attempt),
        }


def save_passage_state(
    passage_id: str,
    payload: dict[str, Any],
    *,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")

        existing = store["attempts"].get(passage_id) or _default_attempt(passage_id)
        updated = dict(existing)

        if "gradingMode" in payload and payload["gradingMode"] in ("immediate", "submit_all"):
            updated["gradingMode"] = payload["gradingMode"]
        if "graded" in payload:
            updated["graded"] = bool(payload["graded"])
        if "answers" in payload and isinstance(payload["answers"], dict):
            updated["answers"] = {str(k): str(v).upper() for k, v in payload["answers"].items() if v}
        if "elapsedMs" in payload:
            updated["elapsedMs"] = max(0, int(payload["elapsedMs"] or 0))
        if "textMarks" in payload and isinstance(payload["textMarks"], list):
            # Preserve any existing aiExplanation if client didn't echo it back.
            old_by_id = {
                str(m.get("id")): m.get("aiExplanation")
                for m in (existing.get("textMarks") or [])
                if isinstance(m, dict) and m.get("id") and m.get("aiExplanation")
            }
            merged_marks = []
            for mark in payload["textMarks"]:
                if not isinstance(mark, dict):
                    continue
                m_copy = dict(mark)
                if not m_copy.get("aiExplanation") and str(m_copy.get("id")) in old_by_id:
                    m_copy["aiExplanation"] = old_by_id[str(m_copy.get("id"))]
                merged_marks.append(m_copy)
            updated["textMarks"] = merged_marks
        if "questionMarks" in payload and isinstance(payload["questionMarks"], dict):
            old_q = existing.get("questionMarks") or {}
            merged_q: dict[str, Any] = {}
            for qid, qm in payload["questionMarks"].items():
                if not isinstance(qm, dict):
                    continue
                q_copy = dict(qm)
                previous = old_q.get(qid)
                prev = previous if isinstance(previous, dict) else {}
                for ai_key in ("aiEvidenceSentence", "aiDistractorTrap", "aiSummary"):
                    if not q_copy.get(ai_key) and prev.get(ai_key):
                        q_copy[ai_key] = prev[ai_key]
                merged_q[str(qid)] = q_copy
            updated["questionMarks"] = merged_q

        # Check auto mastery if fully graded with zero errors and no unresolved active marks.
        questions = passage.get("questions") or []
        if updated.get("graded") and questions:
            all_correct = all(
                str(updated["answers"].get(q["id"]) or "").upper() == str(q["answer"]).upper()
                for q in questions
            )
            active_marks = [
                m for m in (updated.get("textMarks") or [])
                if isinstance(m, dict) and not m.get("archivedFromPriorRun")
            ]
            if all_correct and not active_marks:
                updated["mastered"] = True

        updated["updatedAt"] = iso_utc_now()
        store["attempts"][passage_id] = updated

        if updated.get("graded"):
            _deposit_review_pool_items(store, passage, updated)

        _save_store(store, store_path)
        return {
            "passage": passage,
            "attempt": updated,
            "summary": _summarize_passage(passage, updated),
        }


def reset_passage_for_second_run(
    passage_id: str,
    *,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    """Archive current attempt stats & marks into attemptHistory and clear active answers for a clean rerun."""
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")

        existing = store["attempts"].get(passage_id) or _default_attempt(passage_id)
        summary = _summarize_passage(passage, existing)
        history = list(existing.get("attemptHistory") or [])
        if summary["answeredCount"] > 0 or summary["markCount"] > 0:
            history.append(
                {
                    "archivedAt": iso_utc_now(),
                    "answeredCount": summary["answeredCount"],
                    "correctCount": summary["correctCount"],
                    "wrongCount": summary["wrongCount"],
                    "markCount": summary["markCount"],
                    "elapsedMs": summary["elapsedMs"],
                    "mastered": summary["mastered"],
                    "markedTexts": [str(m.get("text") or "") for m in (existing.get("textMarks") or [])],
                }
            )

        # Keep AI surgical explanations attached on questions & text spans across reruns;
        # clear active blind-mark reasons/notes so second-run answering starts clean.
        preserved_text_marks: list[dict[str, Any]] = []
        for mark in existing.get("textMarks") or []:
            if not isinstance(mark, dict) or not mark.get("aiExplanation"):
                continue
            preserved_text_marks.append(
                {
                    "id": mark.get("id"),
                    "scope": mark.get("scope") or "word",
                    "text": mark.get("text") or "",
                    "paragraphIndex": mark.get("paragraphIndex", 0),
                    "sentenceIndex": mark.get("sentenceIndex", 0),
                    "startTokenIndex": mark.get("startTokenIndex", 0),
                    "endTokenIndex": mark.get("endTokenIndex", 0),
                    "reasons": [],
                    "note": "",
                    "archivedFromPriorRun": True,
                    "aiExplanation": mark["aiExplanation"],
                }
            )

        preserved_q_marks: dict[str, Any] = {}
        for qid, qm in (existing.get("questionMarks") or {}).items():
            if isinstance(qm, dict) and (qm.get("aiEvidenceSentence") or qm.get("aiDistractorTrap") or qm.get("aiSummary")):
                preserved_q_marks[qid] = {
                    "reasons": [],
                    "note": "",
                    "uncertain": False,
                    "aiEvidenceSentence": qm.get("aiEvidenceSentence") or "",
                    "aiDistractorTrap": qm.get("aiDistractorTrap") or "",
                    "aiSummary": qm.get("aiSummary") or "",
                }

        reset_attempt = {
            "passageId": passage_id,
            "gradingMode": existing.get("gradingMode") or "submit_all",
            "graded": False,
            "answers": {},
            "elapsedMs": 0,
            "textMarks": preserved_text_marks,
            "questionMarks": preserved_q_marks,
            "remediationRounds": [],
            "mastered": False,
            "attemptHistory": history[-10:],
            "updatedAt": iso_utc_now(),
        }
        store["attempts"][passage_id] = reset_attempt
        _save_store(store, store_path)
        return {
            "passage": passage,
            "attempt": reset_attempt,
            "summary": _summarize_passage(passage, reset_attempt),
        }


def export_passage_ai_pack(
    passage_id: str,
    *,
    mode: str = "both",
    max_drills: int = 4,
    only_wrong_or_marked: bool = True,
    source_round_id: str | None = None,
    question_ids: list[str] | None = None,
    initial_round: bool = False,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")
        attempt = store.get("attempts", {}).get(passage_id) or _default_attempt(passage_id)
        rounds = attempt.get("remediationRounds") or []
        next_round = 1 if initial_round else len(rounds) + 1
        prior_wrong_drills = []
        if source_round_id:
            source = next((r for r in rounds if r["id"] == source_round_id), None)
            if source is None:
                raise EnglishCourseError("补漏回合已变更，请重新打开当前回合。")
            prior_wrong_drills = [
                drill for drill in source["drills"]
                if source.get("results", {}).get(drill["id"]) is False
            ]
            if not prior_wrong_drills:
                raise EnglishCourseError("当前补漏回合没有待续练的错题。")
            next_round = int(source["roundNumber"]) + 1
        if question_ids is not None:
            selected_ids = set(question_ids)
            passage = {**passage, "questions": [q for q in passage["questions"] if q["id"] in selected_ids]}
        pack = build_external_ai_prompt_pack(
            passage,
            attempt,
            mode=mode,
            max_drills=max_drills,
            round_number=next_round,
            only_wrong_or_marked=only_wrong_or_marked,
            prior_wrong_drills=prior_wrong_drills,
        )
        # Generation may finish after another generation or a second-run reset.
        pack["generationContext"] = {
            "attemptHistory": attempt.get("attemptHistory") or [],
            "roundIds": [r["id"] for r in rounds],
        }
        return pack


def import_passage_ai_response(
    passage_id: str,
    raw_text: str,
    *,
    generation_context: dict[str, Any] | None = None,
    round_number: int | None = None,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")
        attempt = dict(store["attempts"].get(passage_id) or _default_attempt(passage_id))
        rounds = list(attempt.get("remediationRounds") or [])
        if generation_context is not None and generation_context != {
            "attemptHistory": attempt.get("attemptHistory") or [],
            "roundIds": [r["id"] for r in rounds],
        }:
            raise EnglishCourseError("练习已重置或补漏回合已更新，本次生成未导入，请重试。")
        default_round_no = round_number or len(rounds) + 1

        try:
            parsed = parse_external_ai_import(raw_text, default_round_number=default_round_no)
        except ValueError as exc:
            raise EnglishCourseError(str(exc)) from exc

        if round_number is not None:
            parsed["roundNumber"] = round_number

        # 1. Attach surgical explanations back to textMarks.
        exp_marks_by_id = {item["markId"]: item for item in parsed["explanations"].get("marks") or []}
        updated_text_marks: list[dict[str, Any]] = []
        attached_mark_count = 0
        for mark in attempt.get("textMarks") or []:
            m_copy = dict(mark)
            mid = str(m_copy.get("id") or "")
            if mid in exp_marks_by_id:
                m_copy["aiExplanation"] = exp_marks_by_id[mid]
                attached_mark_count += 1
            updated_text_marks.append(m_copy)
        attempt["textMarks"] = updated_text_marks

        # 2. Attach surgical explanations back to questionMarks.
        q_marks = dict(attempt.get("questionMarks") or {})
        attached_question_count = 0
        for q_exp in parsed["explanations"].get("questions") or []:
            qid = q_exp["questionId"]
            if qid not in {q["id"] for q in passage["questions"]}:
                continue
            existing_qm = dict(q_marks.get(qid) or {"reasons": [], "note": "", "uncertain": False})
            if q_exp.get("evidenceSentence"):
                existing_qm["aiEvidenceSentence"] = q_exp["evidenceSentence"]
            if q_exp.get("distractorTrap"):
                existing_qm["aiDistractorTrap"] = q_exp["distractorTrap"]
            if q_exp.get("summary"):
                existing_qm["aiSummary"] = q_exp["summary"]
            q_marks[qid] = existing_qm
            attached_question_count += 1
        attempt["questionMarks"] = q_marks

        # 3. Create AI R_n remediation round if drills exist.
        created_round: dict[str, Any] | None = None
        drills = parsed.get("drills") or []
        if drills:
            created_round = {
                "id": f"round-{uuid.uuid4().hex[:8]}",
                "roundNumber": parsed["roundNumber"],
                "createdAt": iso_utc_now(),
                "drills": drills,
                "results": {},
                "passed": False,
                "skipped": False,
            }
            rounds.append(created_round)
            attempt["remediationRounds"] = rounds
            attempt["mastered"] = False

        attempt["updatedAt"] = iso_utc_now()
        store["attempts"][passage_id] = attempt
        _deposit_review_pool_items(store, passage, attempt)
        _save_store(store, store_path)

        return {
            "passage": passage,
            "attempt": attempt,
            "summary": _summarize_passage(passage, attempt),
            "imported": {
                "attachedMarkExplanations": attached_mark_count,
                "attachedQuestionExplanations": attached_question_count,
                "drillCount": len(drills),
                "roundId": created_round["id"] if created_round else None,
            },
        }


def update_remediation_round(
    passage_id: str,
    round_id: str,
    *,
    results: dict[str, bool] | None = None,
    skipped: bool | None = None,
    mark_mastered: bool | None = None,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        passages = _all_passages(store, cloze_corpus_path=cloze_corpus_path)
        passage = next((p for p in passages if p["id"] == passage_id), None)
        if passage is None:
            raise EnglishCourseError(f"找不到英语刷题篇目：{passage_id}")
        attempt = dict(store["attempts"].get(passage_id) or _default_attempt(passage_id))
        rounds = list(attempt.get("remediationRounds") or [])
        target_round = next((r for r in rounds if r.get("id") == round_id), None)
        if target_round is None:
            raise EnglishCourseError(f"找不到补漏回合：{round_id}")

        if results is not None:
            merged_results = dict(target_round.get("results") or {})
            for drill_id, is_correct in results.items():
                merged_results[str(drill_id)] = bool(is_correct)
            target_round["results"] = merged_results

        if skipped is not None:
            target_round["skipped"] = bool(skipped)

        drill_ids = [str(d["id"]) for d in (target_round.get("drills") or [])]
        round_results = target_round.get("results") or {}
        all_passed = bool(drill_ids) and all(round_results.get(did) is True for did in drill_ids)
        target_round["passed"] = all_passed

        if all_passed or mark_mastered:
            attempt["mastered"] = True

        attempt["remediationRounds"] = rounds
        attempt["updatedAt"] = iso_utc_now()
        store["attempts"][passage_id] = attempt
        _deposit_review_pool_items(store, passage, attempt)
        _save_store(store, store_path)

        return {
            "passage": passage,
            "attempt": attempt,
            "summary": _summarize_passage(passage, attempt),
        }


def import_practice_passages(
    raw_text: str,
    *,
    store_path: Path | None = None,
    cloze_corpus_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        try:
            payload = extract_json_payload(raw_text)
        except ValueError as exc:
            raise EnglishCourseError(str(exc)) from exc

        if isinstance(payload, dict) and isinstance(payload.get("passages"), list):
            raw_list = payload["passages"]
        elif isinstance(payload, list):
            raw_list = payload
        elif isinstance(payload, dict):
            raw_list = [payload]
        else:
            raise EnglishCourseError("导入内容必须是篇章对象、篇章数组或包含 passages 数组的对象。")

        normalized: list[dict[str, Any]] = []
        for item in raw_list:
            try:
                normalized.append(normalize_imported_passage(item))
            except ValueError as exc:
                raise EnglishCourseError(str(exc)) from exc

        if not normalized:
            raise EnglishCourseError("没有可导入的有效篇章。")

        store = _load_store(store_path)
        existing_by_id = {
            str(p["id"]): p
            for p in (store.get("customPassages") or [])
            if isinstance(p, dict) and p.get("id")
        }
        for passage in normalized:
            existing_by_id[passage["id"]] = passage

        store["customPassages"] = list(existing_by_id.values())
        _save_store(store, store_path)
        return {
            "importedCount": len(normalized),
            "importedIds": [p["id"] for p in normalized],
            "overview": get_practice_overview(
                store_path=store_path,
                cloze_corpus_path=cloze_corpus_path,
            ),
        }


def _deposit_review_pool_items(store: dict[str, Any], passage: dict[str, Any], attempt: dict[str, Any]) -> None:
    """Deposit blind-marked words/sentences and wrong-question traps into the independent English review pool."""
    pool = list(store.get("reviewPool") or [])
    by_key = {str(item.get("sourceKey")): item for item in pool if isinstance(item, dict) and item.get("sourceKey")}
    tomorrow = (local_day() + timedelta(days=1)).isoformat()

    for mark in attempt.get("textMarks") or []:
        if not isinstance(mark, dict) or not str(mark.get("text") or "").strip():
            continue
        scope = str(mark.get("scope") or "word")
        text = str(mark.get("text")).strip()
        source_key = f"{passage['id']}:mark:{scope}:{text.lower()}"
        ai_exp = mark.get("aiExplanation") or {}
        if source_key in by_key:
            # Update explanation/reasons if newly enriched.
            existing = by_key[source_key]
            if mark.get("reasons"):
                existing["reasons"] = list(dict.fromkeys([*(existing.get("reasons") or []), *mark["reasons"]]))
            if ai_exp:
                existing["aiExplanation"] = ai_exp
            if mark.get("note"):
                existing["note"] = mark["note"]
        else:
            item = {
                "id": f"rev-{uuid.uuid4().hex[:8]}",
                "sourceKey": source_key,
                "passageId": passage["id"],
                "year": passage["year"],
                "passageTitle": passage["title"],
                "itemType": "sentence" if scope == "sentence" else "word",
                "text": text,
                "contextSentence": str(mark.get("sentenceText") or ""),
                "reasons": list(mark.get("reasons") or []),
                "note": str(mark.get("note") or ""),
                "aiExplanation": ai_exp,
                "dueDate": tomorrow,
                "intervalDays": 1,
                "reps": 0,
                "lapses": 0,
                "createdAt": iso_utc_now(),
            }
            pool.append(item)
            by_key[source_key] = item

    # Also deposit wrong-question distractor traps.
    answers = attempt.get("answers") or {}
    q_marks = attempt.get("questionMarks") or {}
    for q in passage.get("questions") or []:
        qid = q["id"]
        selected = answers.get(qid)
        qm = q_marks.get(qid) or {}
        is_wrong = selected is not None and str(selected).upper() != str(q["answer"]).upper()
        if not (is_wrong or qm.get("uncertain")):
            continue
        source_key = f"{passage['id']}:trap:{qid}"
        trap_text = str(qm.get("aiDistractorTrap") or q.get("explanation") or q["prompt"]).strip()
        evidence = str(qm.get("aiEvidenceSentence") or q.get("evidenceSentence") or "").strip()
        if source_key in by_key:
            existing = by_key[source_key]
            if trap_text:
                existing["text"] = trap_text
            if evidence:
                existing["contextSentence"] = evidence
            if qm.get("reasons"):
                existing["reasons"] = list(dict.fromkeys([*(existing.get("reasons") or []), *qm["reasons"]]))
        else:
            item = {
                "id": f"rev-{uuid.uuid4().hex[:8]}",
                "sourceKey": source_key,
                "passageId": passage["id"],
                "year": passage["year"],
                "passageTitle": passage["title"],
                "itemType": "trap",
                "text": trap_text,
                "contextSentence": evidence or q["prompt"],
                "reasons": list(qm.get("reasons") or []),
                "note": str(qm.get("note") or ""),
                "aiExplanation": {
                    "contextMeaning": str(qm.get("aiDistractorTrap") or ""),
                    "structureSkeleton": str(qm.get("aiSummary") or q.get("explanation") or ""),
                },
                "dueDate": tomorrow,
                "intervalDays": 1,
                "reps": 0,
                "lapses": 0,
                "createdAt": iso_utc_now(),
            }
            pool.append(item)
            by_key[source_key] = item

    store["reviewPool"] = pool


def get_review_pool(*, only_due: bool = False, store_path: Path | None = None) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        today_iso = local_day().isoformat()
        pool = list(store.get("reviewPool") or [])
        due_items = [item for item in pool if str(item.get("dueDate") or "") <= today_iso]
        items = due_items if only_due else pool
        items.sort(key=lambda it: (str(it.get("dueDate") or ""), str(it.get("createdAt") or "")))
        return {
            "today": today_iso,
            "dueCount": len(due_items),
            "totalCount": len(pool),
            "items": items,
        }


def rate_review_pool_item(
    item_id: str,
    rating: str,
    *,
    store_path: Path | None = None,
) -> dict[str, Any]:
    with _STORE_LOCK:
        store = _load_store(store_path)
        pool = list(store.get("reviewPool") or [])
        target = next((item for item in pool if item.get("id") == item_id), None)
        if target is None:
            raise EnglishCourseError(f"找不到英语回访卡点：{item_id}")

        next_schedule = schedule_next_review(
            rating=rating,
            current_reps=int(target.get("reps") or 0),
            current_interval=int(target.get("intervalDays") or 1),
            current_lapses=int(target.get("lapses") or 0),
            today=local_day(),
        )
        target.update(next_schedule)
        target["lastRatedAt"] = iso_utc_now()
        store["reviewPool"] = pool
        _save_store(store, store_path)

        today_iso = local_day().isoformat()
        due_count = sum(1 for item in pool if str(item.get("dueDate") or "") <= today_iso)
        return {
            "item": target,
            "dueCount": due_count,
            "totalCount": len(pool),
        }
