from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Any

PRACTICE_SCHEMA = "english-ii-practice.v1"

WORD_MARK_REASONS = ("不认识", "熟词僻义", "搭配不懂", "不知指代谁")
SENTENCE_MARK_REASONS = ("看不懂意思", "拆不开结构", "长难句绕晕", "逻辑没转过来")
QUESTION_MARK_REASONS = ("定位找错", "同义替换没认出", "掉进选项坑", "观点张冠李戴", "纯粗心")

REASON_TO_LAYER: dict[str, str] = {
    "不认识": "L1",
    "熟词僻义": "L1",
    "搭配不懂": "L1",
    "同义替换没认出": "L1",
    "不知指代谁": "L2",
    "看不懂意思": "L2",
    "拆不开结构": "L2",
    "长难句绕晕": "L2",
    "逻辑没转过来": "L3",
    "观点张冠李戴": "L3",
    "定位找错": "L4",
    "掉进选项坑": "L4",
    "纯粗心": "L4",
}

REVIEW_INTERVAL_LADDER = (1, 3, 7, 15, 30)


def default_demo_passages() -> list[dict[str, Any]]:
    """Clearly labeled sample reading passage so the learner can test the flow before importing past papers."""
    return [
        {
            "id": "demo-reading-1",
            "year": 2025,
            "kind": "reading",
            "slot": "示例体验 · Text 1",
            "title": "示例体验篇：零售商收紧免费退货政策（非真题，供熟悉流程）",
            "isDemo": True,
            "sourceLabel": "示例体验（非真题）",
            "paragraphs": [
                "For more than a decade, free online returns were treated as an untouchable pillar of digital retail. Shoppers routinely ordered three sizes of the same coat, intending from the outset to send two back at the merchant's expense.",
                "Recently, however, rising shipping fuel costs and overcrowded warehouses have forced some major retailers to curb free returns by introducing modest restocking fees. Critics quickly warned that such charges would drive away loyal customers, yet early industry surveys suggest that most buyers accept small fees when product sizing guides are clear.",
                "Still, retail analysts note that charging for returns is rarely a stand-alone cure. Firms that invest in accurate virtual fitting tools and transparent fabric descriptions cut return volumes more effectively than those that rely on penalties alone.",
            ],
            "questions": [
                {
                    "id": "demo-r1-q1",
                    "number": 21,
                    "prompt": "According to Paragraph 2, what have some major retailers begun to do?",
                    "paragraphIndex": 1,
                    "options": [
                        {"id": "A", "text": "Ban online returns for all discounted clothing."},
                        {"id": "B", "text": "Introduce modest fees to limit free returns."},
                        {"id": "C", "text": "Close physical warehouses to lower fuel expenses."},
                        {"id": "D", "text": "Replace loyal buyers with subscription members."},
                    ],
                    "answer": "B",
                    "evidenceSentence": "Recently, however, rising shipping fuel costs and overcrowded warehouses have forced some major retailers to curb free returns by introducing modest restocking fees.",
                    "explanation": "curb 意为“遏制/限制”，对应 B 项 limit；A 项将 curb 偷换为全面禁止 Ban 且加上绝对词 all。",
                },
                {
                    "id": "demo-r1-q2",
                    "number": 22,
                    "prompt": "What do early industry surveys indicate about small return fees?",
                    "paragraphIndex": 1,
                    "options": [
                        {"id": "A", "text": "They immediately alienate the majority of online shoppers."},
                        {"id": "B", "text": "They are generally tolerated if sizing guidance is clear."},
                        {"id": "C", "text": "They completely eliminate unnecessary warehouse crowding."},
                        {"id": "D", "text": "They are welcomed more warmly by critics than by buyers."},
                    ],
                    "answer": "B",
                    "evidenceSentence": "yet early industry surveys suggest that most buyers accept small fees when product sizing guides are clear.",
                    "explanation": "accept 对应 tolerated，when product sizing guides are clear 对应 if sizing guidance is clear；A 项是把反方 Critics 的警告当成调查结果。",
                },
                {
                    "id": "demo-r1-q3",
                    "number": 23,
                    "prompt": "What is retail analysts' view on charging return fees in Paragraph 3?",
                    "paragraphIndex": 2,
                    "options": [
                        {"id": "A", "text": "It works best when paired with better product information."},
                        {"id": "B", "text": "It is far more effective than virtual fitting tools."},
                        {"id": "C", "text": "It solves return problems without any other measures."},
                        {"id": "D", "text": "It should be abandoned in favor of stricter penalties."},
                    ],
                    "answer": "A",
                    "evidenceSentence": "Firms that invest in accurate virtual fitting tools and transparent fabric descriptions cut return volumes more effectively than those that rely on penalties alone.",
                    "explanation": "原文说仅靠收费（penalties alone）不是独立解药，投入虚拟试穿和清晰面料说明更有效，对应 A。",
                },
            ],
        }
    ]


def adapt_cloze_corpus_to_passages(cloze_corpus: dict[str, Any]) -> list[dict[str, Any]]:
    """Convert existing `english-cloze/corpus.json` years into unified practice passages."""
    years = cloze_corpus.get("years")
    if not isinstance(years, list):
        return []

    passages: list[dict[str, Any]] = []
    for item in years:
        if not isinstance(item, dict):
            continue
        year = item.get("year")
        paragraphs = item.get("paragraphs")
        blanks = item.get("blanks")
        if not isinstance(year, int) or not isinstance(paragraphs, list) or not isinstance(blanks, list):
            continue

        paragraph_texts = [str(p) for p in paragraphs if str(p).strip()]
        questions: list[dict[str, Any]] = []
        for idx, blank in enumerate(blanks):
            if not isinstance(blank, dict):
                continue
            num = int(blank.get("n") or (idx + 1))
            raw_options = blank.get("options") or {}
            options: list[dict[str, str]] = []
            if isinstance(raw_options, dict):
                for letter in ("A", "B", "C", "D"):
                    val = raw_options.get(letter) or raw_options.get(letter.lower())
                    if val is not None:
                        options.append({"id": letter, "text": str(val).strip()})
            elif isinstance(raw_options, list):
                for opt_idx, opt in enumerate(raw_options[:4]):
                    letter = ("A", "B", "C", "D")[opt_idx]
                    if isinstance(opt, dict):
                        options.append(
                            {
                                "id": str(opt.get("id") or letter).upper(),
                                "text": str(opt.get("text") or "").strip(),
                            }
                        )
                    else:
                        options.append({"id": letter, "text": str(opt).strip()})

            answer = str(blank.get("answer") or "A").strip().upper()
            para_index = _find_blank_paragraph_index(paragraph_texts, num)
            questions.append(
                {
                    "id": f"cloze-{year}-q{num}",
                    "number": num,
                    "prompt": f"第 {num} 空",
                    "paragraphIndex": para_index,
                    "options": options,
                    "answer": answer,
                    "evidenceSentence": "",
                    "explanation": str(blank.get("explanation") or "").strip(),
                }
            )

        passages.append(
            {
                "id": f"cloze-{year}",
                "year": year,
                "kind": "cloze",
                "slot": "完形",
                "title": str(item.get("title") or f"{year} 年考研英语二 · 完形填空"),
                "isDemo": False,
                "sourceLabel": f"{year} 英二完形",
                "paragraphs": paragraph_texts,
                "questions": questions,
            }
        )
    return passages


def _find_blank_paragraph_index(paragraphs: list[str], blank_number: int) -> int:
    patterns = (
        re.compile(rf"\b_{blank_number}_\b"),
        re.compile(rf"__+{blank_number}__+"),
        re.compile(rf"\(\s*{blank_number}\s*\)"),
        re.compile(rf"\[\s*{blank_number}\s*\]"),
        re.compile(rf"\{{{blank_number}\}}"),
    )
    for idx, para in enumerate(paragraphs):
        if any(pat.search(para) for pat in patterns):
            return idx
    return 0


def normalize_imported_passage(raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize a single imported Cloze or Reading passage."""
    if not isinstance(raw, dict):
        raise ValueError("篇章数据必须是对象。")
    kind = str(raw.get("kind") or "reading").strip().lower()
    if kind not in ("cloze", "reading"):
        raise ValueError("kind 只支持 cloze 或 reading。")
    year_raw = raw.get("year")
    try:
        year = int(year_raw) if year_raw is not None else 2025
    except (TypeError, ValueError) as exc:
        raise ValueError("year 必须是数字年份。") from exc

    slot = str(raw.get("slot") or ("完形" if kind == "cloze" else "Text 1")).strip()
    title = str(raw.get("title") or f"{year} 年英语二 · {slot}").strip()
    raw_paragraphs = raw.get("paragraphs")
    if isinstance(raw_paragraphs, str):
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw_paragraphs) if p.strip()]
    elif isinstance(raw_paragraphs, list):
        paragraphs = [str(p).strip() for p in raw_paragraphs if str(p).strip()]
    else:
        paragraphs = []
    if not paragraphs:
        raise ValueError("缺少文章段落 paragraphs。")

    raw_questions = raw.get("questions") or raw.get("blanks") or []
    if not isinstance(raw_questions, list) or not raw_questions:
        raise ValueError("缺少题目列表 questions。")

    slug_slot = re.sub(r"[^a-z0-9]+", "-", slot.lower()).strip("-") or kind
    passage_id = str(raw.get("id") or f"{kind}-{year}-{slug_slot}").strip()

    questions: list[dict[str, Any]] = []
    for idx, q in enumerate(raw_questions):
        if not isinstance(q, dict):
            continue
        num = int(q.get("number") or q.get("n") or (idx + 1))
        raw_opts = q.get("options") or []
        options: list[dict[str, str]] = []
        if isinstance(raw_opts, dict):
            for letter in ("A", "B", "C", "D"):
                if letter in raw_opts or letter.lower() in raw_opts:
                    options.append(
                        {"id": letter, "text": str(raw_opts.get(letter) or raw_opts.get(letter.lower())).strip()}
                    )
        elif isinstance(raw_opts, list):
            for o_idx, opt in enumerate(raw_opts[:4]):
                letter = ("A", "B", "C", "D")[o_idx]
                if isinstance(opt, dict):
                    options.append(
                        {
                            "id": str(opt.get("id") or letter).strip().upper(),
                            "text": str(opt.get("text") or "").strip(),
                        }
                    )
                else:
                    options.append({"id": letter, "text": str(opt).strip()})
        if len(options) < 2:
            raise ValueError(f"第 {num} 题缺少有效选项。")
        answer = str(q.get("answer") or "A").strip().upper()
        para_idx = q.get("paragraphIndex")
        if not isinstance(para_idx, int) or para_idx < 0 or para_idx >= len(paragraphs):
            para_idx = (
                _find_blank_paragraph_index(paragraphs, num) if kind == "cloze" else min(idx, len(paragraphs) - 1)
            )
        questions.append(
            {
                "id": str(q.get("id") or f"{passage_id}-q{num}").strip(),
                "number": num,
                "prompt": str(q.get("prompt") or f"第 {num} 空").strip(),
                "paragraphIndex": para_idx,
                "options": options,
                "answer": answer,
                "evidenceSentence": str(q.get("evidenceSentence") or "").strip(),
                "explanation": str(q.get("explanation") or "").strip(),
            }
        )

    return {
        "id": passage_id,
        "year": year,
        "kind": kind,
        "slot": slot,
        "title": title,
        "isDemo": bool(raw.get("isDemo", False)),
        "sourceLabel": str(raw.get("sourceLabel") or f"{year} 英二{slot}").strip(),
        "paragraphs": paragraphs,
        "questions": questions,
    }


def extract_json_payload(raw_text: str) -> Any:
    """Parse JSON pasted from external AI, tolerating markdown code fences and surrounding prose."""
    cleaned = str(raw_text or "").strip()
    if not cleaned:
        raise ValueError("粘贴内容为空。")

    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        first_brace = cleaned.find("{")
        last_brace = cleaned.rfind("}")
        if first_brace != -1 and last_brace > first_brace:
            try:
                return json.loads(cleaned[first_brace : last_brace + 1])
            except json.JSONDecodeError as exc:
                raise ValueError(f"JSON 格式有误：{exc.msg}") from exc
        raise ValueError("未能识别有效 JSON，请确认复制了外部 AI 输出的完整 JSON。") from None


def schedule_next_review(
    *,
    rating: str,
    current_reps: int,
    current_interval: int,
    current_lapses: int,
    today: date,
) -> dict[str, Any]:
    """Pure spaced-repetition step for the independent English Review Pool."""
    normalized = str(rating or "good").strip().lower()
    if normalized == "again":
        next_interval = 1
        next_reps = 0
        next_lapses = current_lapses + 1
    elif normalized == "easy":
        next_reps = current_reps + 2
        ladder_idx = min(len(REVIEW_INTERVAL_LADDER) - 1, next_reps)
        next_interval = max(REVIEW_INTERVAL_LADDER[ladder_idx], current_interval * 2 if current_interval > 0 else 3)
        next_lapses = current_lapses
    else:
        next_reps = current_reps + 1
        ladder_idx = min(len(REVIEW_INTERVAL_LADDER) - 1, current_reps)
        next_interval = REVIEW_INTERVAL_LADDER[ladder_idx]
        next_lapses = current_lapses

    due_date = (today + timedelta(days=next_interval)).isoformat()
    return {
        "reps": next_reps,
        "intervalDays": next_interval,
        "lapses": next_lapses,
        "dueDate": due_date,
    }


def compute_error_layer_stats(attempts: dict[str, dict[str, Any]]) -> dict[str, int]:
    """Aggregate cognitive error-layer counts across all recorded English practice attempts."""
    counts = {"L1": 0, "L2": 0, "L3": 0, "L4": 0}
    for attempt in attempts.values():
        if not isinstance(attempt, dict):
            continue
        for mark in attempt.get("textMarks") or []:
            reasons = mark.get("reasons") or []
            if not reasons:
                scope = mark.get("scope")
                counts["L2" if scope == "sentence" else "L1"] += 1
            else:
                for reason in reasons:
                    layer = REASON_TO_LAYER.get(str(reason), "L1")
                    if layer in counts:
                        counts[layer] += 1
        for q_mark in (attempt.get("questionMarks") or {}).values():
            if not isinstance(q_mark, dict):
                continue
            for reason in q_mark.get("reasons") or []:
                layer = REASON_TO_LAYER.get(str(reason), "L4")
                if layer in counts:
                    counts[layer] += 1
    return counts
