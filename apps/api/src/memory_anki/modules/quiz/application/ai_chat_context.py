from __future__ import annotations

import json
import re
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.infrastructure.db._tables.study import QuestionAttempt
from memory_anki.modules.content.public.queries import resolve_palace_title

MAX_EXTRA_PALACES = 5
MAX_EXTRA_QUESTIONS = 6
MAX_PALACE_OUTLINE_CHARS = 12_000
MAX_NOTE_CHARS = 8_000
MAX_AUTO_RECALL_CHARS = 5_500

_HTML_RE = re.compile(r"<[^>]+>")
_QUOTED_RE = re.compile(r"[《「“\"']([^《》「」“”\"'\n]{2,18})[》」”\"']")
_TOKEN_RE = re.compile(r"[\u4e00-\u9fff]{2,8}|[A-Za-z0-9_-]{3,24}")
_NOISE_PREFIX_RE = re.compile(r"(?:【[^】]{1,40}】|[（(][^）)]{1,20}[）)])")

_STOPWORDS = frozenset(
    {
        "什么",
        "为什么",
        "怎么",
        "怎样",
        "如何",
        "哪个",
        "哪些",
        "这个",
        "那个",
        "这道",
        "本题",
        "之前",
        "以前",
        "有个",
        "有一",
        "时候",
        "东西",
        "意思",
        "区别",
        "联系",
        "对比",
        "比较",
        "不同",
        "相同",
        "相同点",
        "不同点",
        "特点",
        "特征",
        "内容",
        "核心",
        "一下",
        "讲讲",
        "说说",
        "分析",
        "解释",
        "帮我",
        "请问",
        "可以",
        "是不是",
        "有没有",
        "怎么记",
        "口诀",
        "例子",
        "选项",
        "题目",
        "题干",
        "解析",
        "答案",
        "正确",
        "错误",
        "答错",
        "误选",
        "错在",
        "哪一步",
        "属于",
        "不属于",
        "下列",
        "关于",
        "说法",
        "表述",
        "观点",
        "主张",
        "其中",
        "主要",
        "重要",
        "不是",
        "而是",
        "因为",
        "所以",
        "但是",
        "如果",
        "就是",
        "还是",
        "或者",
        "以及",
        "还有",
        "对应",
        "导图",
        "宫殿",
        "章节",
        "总结",
        "梳理",
        "脉络",
        "顺序",
        "怎么排",
        "阶段",
        "时期",
        "老师",
        "真题",
        "自命题",
        "选择",
        "多选",
        "单选",
        "判断",
        "变式题",
        "举个例子",
        "讲透",
    }
)


def _strip_html(text: Any) -> str:
    if not isinstance(text, str):
        return ""
    return _HTML_RE.sub("", text).replace("&nbsp;", " ").strip()


def _clip(text: str, limit: int) -> str:
    clean = text.strip()
    return clean if len(clean) <= limit else clean[: limit - 1] + "…"


def _parse_doc(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else None
        except ValueError:
            return None
    return None


def _node_label(node: dict[str, Any]) -> str:
    data = node.get("data")
    if isinstance(data, dict):
        raw = data.get("text")
    else:
        raw = node.get("text")
    return re.sub(r"\s+", " ", _strip_html(str(raw or ""))).strip()


def render_palace_outline(editor_doc: Any, *, title: str = "", max_chars: int = MAX_PALACE_OUTLINE_CHARS) -> str:
    doc = _parse_doc(editor_doc)
    root = doc.get("root") if isinstance(doc, dict) else None
    if not isinstance(root, dict):
        return ""
    lines: list[str] = []

    def walk(node: dict[str, Any], depth: int) -> None:
        text = _node_label(node)
        if text:
            lines.append(f"{'  ' * depth}- {text}")
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child, depth + 1)

    walk(root, 0)
    if not lines:
        return ""
    header = f"宫殿：{title}\n" if title and not lines[0].endswith(title) else ""
    body = header + "\n".join(lines)
    if len(body) > max_chars:
        return body[: max_chars - 24] + "\n…（导图过长，已截断）"
    return body


def extract_matched_branches(
    editor_doc: Any,
    *,
    keywords: list[str],
    max_branches: int = 3,
    max_chars: int = 1_400,
) -> str:
    """Extract only the mindmap branches matching keywords (with their ancestor path)."""
    if not keywords:
        return ""
    doc = _parse_doc(editor_doc)
    root = doc.get("root") if isinstance(doc, dict) else None
    if not isinstance(root, dict):
        return ""

    hits: list[tuple[int, list[str], dict[str, Any]]] = []

    def walk(node: dict[str, Any], path: list[str]) -> None:
        label = _node_label(node)
        next_path = [*path, label] if label else path
        lower = label.lower()
        score = sum(2 if len(kw) >= 3 else 1 for kw in keywords if kw.lower() in lower)
        if score > 0 and label:
            hits.append((score, next_path, node))
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child, next_path)

    walk(root, [])
    if not hits:
        return ""
    hits.sort(key=lambda item: (-item[0], len(item[1])))

    def render_subtree(node: dict[str, Any], depth: int, max_depth: int, out: list[str]) -> None:
        if depth > max_depth or len(out) >= 24:
            return
        for child in node.get("children") or []:
            if not isinstance(child, dict):
                continue
            lbl = _node_label(child)
            if lbl:
                out.append(f"{'  ' * depth}- {lbl}")
            render_subtree(child, depth + 1, max_depth, out)

    sections: list[str] = []
    seen_paths: set[str] = set()
    for _, path, node in hits:
        key = " › ".join(path)
        if any(key.startswith(prev) or prev.startswith(key) for prev in seen_paths):
            continue
        seen_paths.add(key)
        sub_lines: list[str] = [f"路径：{key}"]
        render_subtree(node, 1, 2, sub_lines)
        sections.append("\n".join(sub_lines))
        if len(sections) >= max_branches:
            break

    joined = "\n\n".join(sections)
    return _clip(joined, max_chars)


_PARTICLE_SPLIT_RE = re.compile(r"[的了是在这那个也还都说选而不为和与中里上下吗呢吧啊嘛就才把被给向从到对很最更太]")


_NOISE_PHRASE_RE = re.compile(
    r"(?:之前有个|以前有个|之前有|以前有|那个时候|这个时候|什么时候|怎么回事|为什么会|为什么|是不是|有没有|能不能|到底|其实|但是|可是|不过|因为|所以|那么|怎么|怎样|什么|时候|之前|以前|有个|一道|这题|那题|本题|这道|那道|东西|这里|那里)"
)


def extract_keywords(text: str, *, limit: int = 8) -> list[str]:
    """Extract salient domain phrases/terms from Chinese/English query text."""
    cleaned = _NOISE_PHRASE_RE.sub(" ", _NOISE_PREFIX_RE.sub(" ", text or ""))
    candidates: list[str] = []
    seen: set[str] = set()

    def push(token: str) -> None:
        t = token.strip()
        if len(t) < 2 or t in _STOPWORDS:
            return
        low = t.lower()
        if low in seen:
            return
        seen.add(low)
        candidates.append(t)

    for match in _QUOTED_RE.findall(cleaned):
        push(match)

    # First split by non-word punctuation/whitespace, then split Chinese runs on common particles
    for raw_tok in _TOKEN_RE.findall(cleaned):
        if raw_tok in _STOPWORDS:
            continue
        if re.match(r"^[A-Za-z0-9_-]+$", raw_tok):
            push(raw_tok)
            continue
        pieces = [p for p in _PARTICLE_SPLIT_RE.split(raw_tok) if len(p) >= 2]
        if not pieces and len(raw_tok) <= 6:
            pieces = [raw_tok]
        for p in pieces:
            if p in _STOPWORDS:
                continue
            if len(p) <= 6:
                push(p)
            else:
                for sw in ("什么", "怎么", "为什么", "时候", "没有", "区别", "对应", "之前", "以后"):
                    p = p.replace(sw, " ")
                for sub in p.split():
                    if 2 <= len(sub) <= 6:
                        push(sub)
                    elif len(sub) > 6:
                        push(sub[:4])
                        push(sub[-4:])

    # Prefer longer, more specific terms first (Timsort is stable)
    candidates.sort(key=lambda item: -min(len(item), 6))
    return candidates[:limit]


def _palace_meta(session: Session, palace_id: int | None) -> tuple[int | None, int | None, str]:
    """Return (subject_id, chapter_id, subject_name) for a palace."""
    if not palace_id:
        return None, None, ""
    palace = session.get(Palace, int(palace_id))
    if palace is None or not palace.primary_chapter_id:
        return None, None, ""
    chapter = session.get(Chapter, palace.primary_chapter_id)
    if chapter is None:
        return None, None, ""
    subject = session.get(Subject, chapter.subject_id) if chapter.subject_id else None
    return chapter.subject_id, chapter.id, (subject.name if subject else "")


def _json_load(raw: Any, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _answer_text(options: list[dict[str, Any]], payload: dict[str, Any]) -> str:
    by_id = {str(o.get("id") or ""): str(o.get("text") or "").strip() for o in options if isinstance(o, dict)}
    multi = payload.get("correct_option_ids") or payload.get("correctOptionIds")
    if isinstance(multi, list) and multi:
        return "、".join(f"{k}.{by_id[k]}" if k in by_id else str(k) for k in multi)
    single = payload.get("correct_option_id") or payload.get("correctOptionId")
    if isinstance(single, list) and single:
        return "、".join(f"{k}.{by_id[k]}" if k in by_id else str(k) for k in single)
    if isinstance(single, str) and single:
        return f"{single}.{by_id[single]}" if single in by_id else single
    ref = payload.get("reference_answer")
    return _clip(str(ref or ""), 240)


def _format_question_detail(
    question: PalaceQuizQuestion,
    *,
    palace_title: str = "",
    attempt: QuestionAttempt | None = None,
) -> str:
    options = _json_load(question.options_json, [])
    payload = _json_load(question.answer_payload_json, {})
    lines: list[str] = []
    if palace_title:
        lines.append(f"所属宫殿：{palace_title}")
    lines.append(f"题干：{question.stem.strip()}")
    if isinstance(options, list) and options:
        for opt in options:
            if isinstance(opt, dict):
                lines.append(f"  {opt.get('id', '')}. {str(opt.get('text') or '').strip()}")
    ans = _answer_text(options if isinstance(options, list) else [], payload if isinstance(payload, dict) else {})
    if ans:
        lines.append(f"正确答案：{ans}")
    if attempt is not None:
        att_data = _json_load(attempt.answer_json, {})
        sel = (
            att_data.get("selectedOptionIds")
            or att_data.get("selectedOptionId")
            or att_data.get("selected_option_id")
        )
        if sel:
            by_id = {str(o.get("id") or ""): str(o.get("text") or "").strip() for o in options if isinstance(o, dict)}
            if isinstance(sel, list):
                sel_txt = "、".join(f"{k}.{by_id.get(str(k), '')}" for k in sel)
            else:
                sel_txt = f"{sel}.{by_id.get(str(sel), '')}"
            status_lbl = "曾答对" if attempt.correct else "曾答错"
            lines.append(f"学习者历史作答（{status_lbl}）：{sel_txt}")
    if question.analysis and question.analysis.strip():
        lines.append(f"解析：{_clip(question.analysis.strip(), 420)}")
    return "\n".join(lines)


def _latest_attempts_map(session: Session, question_ids: list[int]) -> dict[int, QuestionAttempt]:
    if not question_ids:
        return {}
    rows = (
        session.query(QuestionAttempt)
        .filter(QuestionAttempt.question_id.in_(question_ids))
        .order_by(QuestionAttempt.answered_at.desc(), QuestionAttempt.id.desc())
        .all()
    )
    latest: dict[int, QuestionAttempt] = {}
    for row in rows:
        if row.question_id is not None and int(row.question_id) not in latest:
            latest[int(row.question_id)] = row
    return latest


def _wrong_question_id_set(session: Session, question_ids: list[int]) -> set[int]:
    if not question_ids:
        return set()
    rows = (
        session.query(QuestionAttempt.question_id)
        .filter(QuestionAttempt.question_id.in_(question_ids), QuestionAttempt.correct.is_(False))
        .distinct()
        .all()
    )
    return {int(r[0]) for r in rows if r[0] is not None}


def _snippet(text: str, query: str, radius: int = 24) -> str:
    clean = re.sub(r"\s+", " ", _strip_html(text)).strip()
    if not clean:
        return ""
    idx = clean.lower().find(query.lower())
    if idx < 0:
        return _clip(clean, radius * 2)
    start = max(0, idx - radius)
    end = min(len(clean), idx + len(query) + radius)
    return ("…" if start > 0 else "") + clean[start:end] + ("…" if end < len(clean) else "")


def _palace_item(palace: Palace, chapter_map: dict[int, tuple[str, str]], match_snippet: str = "") -> dict[str, Any]:
    subject_name, chapter_name = chapter_map.get(palace.primary_chapter_id or 0, ("", ""))
    return {
        "id": int(palace.id),
        "title": resolve_palace_title(palace),
        "subject": subject_name,
        "chapter": chapter_name,
        "match_snippet": match_snippet,
    }


def _chapter_lookup(session: Session) -> dict[int, tuple[str, str]]:
    rows = session.query(Chapter).options(joinedload(Chapter.subject)).all()
    return {int(ch.id): (ch.subject.name if ch.subject else "", ch.name) for ch in rows}


def _doc_like_cond(col: Any, kw: str) -> Any:
    """Match both raw UTF-8 JSON and \\uXXXX-escaped JSON in SQLite columns."""
    escaped = json.dumps(kw, ensure_ascii=True)[1:-1]
    if escaped != kw:
        return or_(col.like(f"%{kw}%"), col.like(f"%{escaped}%"))
    return col.like(f"%{kw}%")


def search_context_picker(
    session: Session,
    *,
    palace_id: int | None = None,
    question_id: int | None = None,
    query: str = "",
    kind: str = "all",
    limit: int = 12,
) -> dict[str, Any]:
    """Recommendations (when query is empty) or full-library search for the '+ 加参考' picker."""
    limit = max(1, min(int(limit), 25))
    q_text = (query or "").strip()
    subject_id, chapter_id, _ = _palace_meta(session, palace_id)
    chapter_map = _chapter_lookup(session)
    palaces_out: list[dict[str, Any]] = []
    questions_out: list[dict[str, Any]] = []

    if not q_text:
        if kind in ("all", "palace"):
            # Same-chapter siblings first, then same-subject palaces
            seen_pids: set[int] = {int(palace_id)} if palace_id else set()
            if chapter_id:
                siblings = (
                    session.query(Palace)
                    .filter(Palace.archived.is_(False), Palace.primary_chapter_id == chapter_id)
                    .order_by(Palace.id.asc())
                    .all()
                )
                for p in siblings:
                    if int(p.id) not in seen_pids:
                        seen_pids.add(int(p.id))
                        palaces_out.append(_palace_item(p, chapter_map, "同章宫殿"))
            if subject_id and len(palaces_out) < limit:
                subj_ch_ids = [
                    int(r[0]) for r in session.query(Chapter.id).filter(Chapter.subject_id == subject_id).all()
                ]
                if subj_ch_ids:
                    more = (
                        session.query(Palace)
                        .filter(Palace.archived.is_(False), Palace.primary_chapter_id.in_(subj_ch_ids))
                        .order_by(Palace.updated_at.desc(), Palace.id.desc())
                        .limit(limit * 2)
                        .all()
                    )
                    for p in more:
                        if int(p.id) not in seen_pids:
                            seen_pids.add(int(p.id))
                            palaces_out.append(_palace_item(p, chapter_map, "同学科宫殿"))
                            if len(palaces_out) >= limit:
                                break
        if kind in ("all", "question") and palace_id:
            q_rows = (
                session.query(PalaceQuizQuestion)
                .filter(
                    PalaceQuizQuestion.palace_id == int(palace_id),
                    PalaceQuizQuestion.deleted_at.is_(None),
                )
                .order_by(PalaceQuizQuestion.id.desc())
                .limit(40)
                .all()
            )
            q_rows = [r for r in q_rows if question_id is None or int(r.id) != int(question_id)]
            wrong_set = _wrong_question_id_set(session, [int(r.id) for r in q_rows])
            q_rows.sort(key=lambda r: (0 if int(r.id) in wrong_set else 1, -len(r.analysis or "")))
            cur_palace = session.get(Palace, int(palace_id))
            cur_title = resolve_palace_title(cur_palace) if cur_palace else ""
            subj_name = chapter_map.get(cur_palace.primary_chapter_id or 0, ("", ""))[0] if cur_palace else ""
            for r in q_rows[:limit]:
                questions_out.append(
                    {
                        "id": int(r.id),
                        "palace_id": int(r.palace_id) if r.palace_id else None,
                        "palace_title": cur_title,
                        "subject": subj_name,
                        "stem": _clip(r.stem, 110),
                        "wrong_before": int(r.id) in wrong_set,
                    }
                )
        return {"palaces": palaces_out[:limit], "questions": questions_out[:limit], "mode": "recommended"}

    like = f"%{q_text}%"
    if kind in ("all", "palace"):
        rows = (
            session.query(Palace)
            .filter(
                Palace.archived.is_(False),
                or_(
                    Palace.title.like(like),
                    Palace.manual_title.like(like),
                    _doc_like_cond(Palace.editor_doc, q_text),
                ),
            )
            .limit(40)
            .all()
        )
        # Prioritize same-subject palaces, then title matches over body matches
        subj_ch_set = (
            {int(r[0]) for r in session.query(Chapter.id).filter(Chapter.subject_id == subject_id).all()}
            if subject_id
            else set()
        )

        def rank_palace(p: Palace) -> tuple[int, int, int]:
            in_subj = 0 if (p.primary_chapter_id or 0) in subj_ch_set else 1
            title = resolve_palace_title(p).lower()
            in_title = 0 if q_text.lower() in title else 1
            is_cur = 1 if (palace_id and int(p.id) == int(palace_id)) else 0
            return (is_cur, in_subj, in_title)

        rows.sort(key=rank_palace)
        for p in rows[:limit]:
            title = resolve_palace_title(p)
            if q_text.lower() in title.lower():
                snip = ""
            else:
                branch = extract_matched_branches(p.editor_doc, keywords=[q_text], max_branches=1, max_chars=90)
                snip = branch.splitlines()[0].removeprefix("路径：") if branch else ""
            palaces_out.append(_palace_item(p, chapter_map, snip))

    if kind in ("all", "question"):
        q_rows = (
            session.query(PalaceQuizQuestion)
            .options(joinedload(PalaceQuizQuestion.palace))
            .outerjoin(Palace, PalaceQuizQuestion.palace_id == Palace.id)
            .filter(
                PalaceQuizQuestion.deleted_at.is_(None),
                or_(PalaceQuizQuestion.palace_id.is_(None), Palace.archived.is_(False)),
                or_(
                    PalaceQuizQuestion.stem.like(like),
                    PalaceQuizQuestion.options_json.like(like),
                    PalaceQuizQuestion.analysis.like(like),
                ),
            )
            .limit(40)
            .all()
        )
        q_rows = [r for r in q_rows if question_id is None or int(r.id) != int(question_id)]
        wrong_set = _wrong_question_id_set(session, [int(r.id) for r in q_rows])
        subj_ch_set = (
            {int(r[0]) for r in session.query(Chapter.id).filter(Chapter.subject_id == subject_id).all()}
            if subject_id
            else set()
        )

        def rank_q(r: PalaceQuizQuestion) -> tuple[int, int, int]:
            p = r.palace
            in_subj = 0 if (p and (p.primary_chapter_id or 0) in subj_ch_set) else 1
            in_stem = 0 if q_text.lower() in (r.stem or "").lower() else 1
            was_wrong = 0 if int(r.id) in wrong_set else 1
            return (in_subj, was_wrong, in_stem)

        q_rows.sort(key=rank_q)
        for r in q_rows[:limit]:
            p = r.palace
            subj_name = chapter_map.get(p.primary_chapter_id or 0, ("", ""))[0] if p else ""
            questions_out.append(
                {
                    "id": int(r.id),
                    "palace_id": int(r.palace_id) if r.palace_id else None,
                    "palace_title": resolve_palace_title(p) if p else "",
                    "subject": subj_name,
                    "stem": _clip(r.stem, 110),
                    "wrong_before": int(r.id) in wrong_set,
                }
            )

    return {"palaces": palaces_out[:limit], "questions": questions_out[:limit], "mode": "search"}


def _build_subject_syllabus_index(
    session: Session, subject_id: int, subject_name: str, current_palace_id: int | None
) -> str:
    chapters = (
        session.query(Chapter)
        .filter(Chapter.subject_id == subject_id)
        .order_by(Chapter.sort_order.asc(), Chapter.id.asc())
        .all()
    )
    if not chapters:
        return ""
    ch_ids = [int(ch.id) for ch in chapters]
    palaces = (
        session.query(Palace)
        .filter(Palace.archived.is_(False), Palace.primary_chapter_id.in_(ch_ids))
        .order_by(Palace.id.asc())
        .all()
    )
    by_ch: dict[int, list[str]] = {}
    for p in palaces:
        title = resolve_palace_title(p)
        if current_palace_id and int(p.id) == int(current_palace_id):
            title = f"{title}（当前）"
        by_ch.setdefault(int(p.primary_chapter_id or 0), []).append(title)
    lines = [f"学科「{subject_name}」知识目录："]
    seen_titles: set[str] = set()
    for ch in chapters:
        titles = []
        for t in by_ch.get(int(ch.id), []):
            if t not in seen_titles:
                seen_titles.add(t)
                titles.append(t)
        if not titles:
            continue
        if len(titles) == 1 and titles[0].startswith(ch.name):
            lines.append(f"- {titles[0]}")
        else:
            lines.append(f"- {ch.name}：{' / '.join(titles)}")
    return _clip("\n".join(lines), 800)


def _auto_recall_attachment(
    session: Session,
    *,
    current_palace_id: int | None,
    current_question_id: int | None,
    excluded_palace_ids: set[int],
    excluded_question_ids: set[int],
    user_message: str,
    question_stem: str,
) -> dict[str, str] | None:
    subject_id, _, subject_name = _palace_meta(session, current_palace_id)
    msg_keywords = extract_keywords(user_message, limit=6)
    stem_keywords = extract_keywords(question_stem, limit=4)
    # Combine user-message terms + top stem terms so follow-ups like "之前有道题选的愚" still anchor on 晏阳初
    merged: list[str] = []
    for kw in [*msg_keywords, *stem_keywords[:2]]:
        if kw not in merged:
            merged.append(kw)
    search_keywords = merged[:6]
    if not search_keywords and not subject_id:
        return None

    sections: list[str] = []
    stats: list[str] = []

    subj_ch_ids: list[int] = []
    if subject_id:
        subj_ch_ids = [int(r[0]) for r in session.query(Chapter.id).filter(Chapter.subject_id == subject_id).all()]
        syllabus = _build_subject_syllabus_index(session, subject_id, subject_name, current_palace_id)
        if syllabus:
            sections.append(syllabus)

    # 1) Cross-question recall: find related questions in the bank (prioritizing user message keywords + wrong attempts)
    if search_keywords:
        kw_subset = search_keywords[:5]
        conds = [
            or_(
                PalaceQuizQuestion.stem.like(f"%{kw}%"),
                PalaceQuizQuestion.options_json.like(f"%{kw}%"),
                PalaceQuizQuestion.analysis.like(f"%{kw}%"),
            )
            for kw in kw_subset
        ]
        q_query = (
            session.query(PalaceQuizQuestion)
            .options(joinedload(PalaceQuizQuestion.palace))
            .outerjoin(Palace, PalaceQuizQuestion.palace_id == Palace.id)
            .filter(
                PalaceQuizQuestion.deleted_at.is_(None),
                or_(PalaceQuizQuestion.palace_id.is_(None), Palace.archived.is_(False)),
                or_(*conds),
            )
        )
        if subj_ch_ids:
            q_query = q_query.filter(Palace.primary_chapter_id.in_(subj_ch_ids))
        candidates = q_query.limit(40).all()
        skip_qids = set(excluded_question_ids)
        if current_question_id:
            skip_qids.add(int(current_question_id))
        candidates = [c for c in candidates if int(c.id) not in skip_qids]

        if candidates:
            attempts = _latest_attempts_map(session, [int(c.id) for c in candidates])

            def score_q(row: PalaceQuizQuestion) -> tuple[int, int, int]:
                blob = f"{row.stem} {row.options_json or ''} {row.analysis or ''}".lower()
                msg_hits = sum(2 for kw in msg_keywords if kw.lower() in blob)
                stem_hits = sum(2 for kw in stem_keywords if kw.lower() in blob)
                att = attempts.get(int(row.id))
                wrong_boost = 3 if (att is not None and not att.correct) else (1 if att is not None else 0)
                same_palace = 3 if (current_palace_id and row.palace_id == current_palace_id) else 0
                return (
                    -(msg_hits * 2 + stem_hits + wrong_boost + same_palace),
                    -len(row.analysis or ""),
                    -int(row.id),
                )

            candidates.sort(key=score_q)
            picked_qs = candidates[:3]
            q_blocks = [
                f"【库内相关题 {idx}】\n"
                + _format_question_detail(
                    row,
                    palace_title=resolve_palace_title(row.palace) if row.palace else "",
                    attempt=attempts.get(int(row.id)),
                )
                for idx, row in enumerate(picked_qs, 1)
            ]
            sections.append("\n\n".join(q_blocks))
            stats.append(f"{len(picked_qs)} 道相关题")

    # 2) Cross-palace mindmap branch recall: only when user's question brings specific terms
    if msg_keywords and subj_ch_ids:
        kw_subset = msg_keywords[:4]
        skip_pids = set(excluded_palace_ids)
        if current_palace_id:
            skip_pids.add(int(current_palace_id))
        p_conds = [
            or_(
                Palace.title.like(f"%{kw}%"),
                Palace.manual_title.like(f"%{kw}%"),
                _doc_like_cond(Palace.editor_doc, kw),
            )
            for kw in kw_subset
        ]
        other_palaces = (
            session.query(Palace)
            .filter(
                Palace.archived.is_(False),
                Palace.primary_chapter_id.in_(subj_ch_ids),
                or_(*p_conds),
            )
            .limit(12)
            .all()
        )
        other_palaces = [p for p in other_palaces if int(p.id) not in skip_pids]
        branch_blocks: list[str] = []
        for p in other_palaces:
            branches = extract_matched_branches(p.editor_doc, keywords=kw_subset, max_branches=2, max_chars=1_000)
            if not branches:
                continue
            branch_blocks.append(f"【其他宫殿导图片段：{resolve_palace_title(p)}】\n{branches}")
            if len(branch_blocks) >= 2:
                break
        if branch_blocks:
            sections.append("\n\n".join(branch_blocks))
            stats.append(f"{len(branch_blocks)} 处跨宫殿导图")

    if not sections:
        return None
    label = f"智能关联：{' · '.join(stats)}" if stats else "智能关联：学科脉络"
    return {
        "kind": "auto_recall",
        "label": label,
        "text": _clip("\n\n".join(sections), MAX_AUTO_RECALL_CHARS),
    }


def resolve_extra_attachments(
    session: Session,
    *,
    current_palace_id: int | None = None,
    current_question_id: int | None = None,
    user_message: str = "",
    question_stem: str = "",
    palace_ids: list[int] | None = None,
    question_ids: list[int] | None = None,
    custom_note: str = "",
    auto_recall: bool = False,
) -> list[dict[str, str]]:
    """Resolve user-selected extra palaces/questions/notes plus optional auto-recall context."""
    resolved: list[dict[str, str]] = []
    used_pids: set[int] = set()
    used_qids: set[int] = set()

    for raw_pid in (palace_ids or [])[:MAX_EXTRA_PALACES]:
        try:
            pid = int(raw_pid)
        except (TypeError, ValueError):
            continue
        if pid in used_pids:
            continue
        palace = session.get(Palace, pid)
        if palace is None or palace.archived:
            continue
        title = resolve_palace_title(palace)
        outline = render_palace_outline(palace.editor_doc, title=title, max_chars=MAX_PALACE_OUTLINE_CHARS)
        if not outline:
            continue
        used_pids.add(pid)
        resolved.append({"kind": "extra_mindmap", "label": _clip(f"导图：{title}", 60), "text": outline})

    raw_qids: list[int] = []
    for raw_qid in (question_ids or [])[:MAX_EXTRA_QUESTIONS]:
        try:
            qid = int(raw_qid)
        except (TypeError, ValueError):
            continue
        if qid not in used_qids:
            used_qids.add(qid)
            raw_qids.append(qid)
    if raw_qids:
        rows = (
            session.query(PalaceQuizQuestion)
            .options(joinedload(PalaceQuizQuestion.palace))
            .filter(PalaceQuizQuestion.id.in_(raw_qids), PalaceQuizQuestion.deleted_at.is_(None))
            .all()
        )
        attempts = _latest_attempts_map(session, [int(r.id) for r in rows])
        by_id = {int(r.id): r for r in rows}
        for qid in raw_qids:
            row = by_id.get(qid)
            if row is None:
                continue
            ptitle = resolve_palace_title(row.palace) if row.palace else ""
            detail = _format_question_detail(row, palace_title=ptitle, attempt=attempts.get(qid))
            short = _clip(re.sub(r"\s+", " ", _NOISE_PREFIX_RE.sub("", row.stem)).strip() or row.stem, 24)
            resolved.append({"kind": "extra_question", "label": f"参考题：{short}", "text": detail})

    note = str(custom_note or "").strip()
    if note:
        resolved.append({"kind": "note", "label": "补充笔记", "text": _clip(note, MAX_NOTE_CHARS)})

    if auto_recall:
        recalled = _auto_recall_attachment(
            session,
            current_palace_id=current_palace_id,
            current_question_id=current_question_id,
            excluded_palace_ids=used_pids,
            excluded_question_ids=used_qids,
            user_message=user_message,
            question_stem=question_stem,
        )
        if recalled is not None:
            resolved.append(recalled)

    return resolved
