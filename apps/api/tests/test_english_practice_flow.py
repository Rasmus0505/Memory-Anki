from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from memory_anki.modules.english.application.practice_flow_service import (
    export_passage_ai_pack,
    get_passage_detail,
    get_practice_overview,
    get_review_pool,
    import_passage_ai_response,
    import_practice_passages,
    rate_review_pool_item,
    reset_passage_for_second_run,
    save_passage_state,
    update_remediation_round,
)
from memory_anki.modules.english.domain.practice_flow import (
    adapt_cloze_corpus_to_passages,
    schedule_next_review,
)


def test_cloze_corpus_adapter_builds_cloze_passage():
    corpus = {
        "schema": "english-ii-cloze.v1",
        "years": [
            {
                "year": 2020,
                "paragraphs": ["Many people __1__ that exercise helps sleep."],
                "blanks": [
                    {
                        "n": 1,
                        "options": {"A": "believe", "B": "deny", "C": "refuse", "D": "ignore"},
                        "answer": "A",
                    }
                ],
            }
        ],
    }
    passages = adapt_cloze_corpus_to_passages(corpus)
    assert len(passages) == 1
    assert passages[0]["id"] == "cloze-2020"
    assert passages[0]["kind"] == "cloze"
    assert passages[0]["questions"][0]["answer"] == "A"
    assert len(passages[0]["questions"][0]["options"]) == 4


def test_full_practice_blind_mark_ai_remediation_and_review_pool_flow(tmp_path: Path):
    store_path = tmp_path / "english-practice" / "store.json"
    cloze_path = tmp_path / "english-cloze" / "corpus.json"
    cloze_path.parent.mkdir(parents=True, exist_ok=True)
    cloze_path.write_text(json.dumps({"schema": "english-ii-cloze.v1", "years": []}), encoding="utf-8")

    # 1. Overview contains sample demo reading passage when no real readings exist yet.
    overview = get_practice_overview(store_path=store_path, cloze_corpus_path=cloze_path)
    assert overview["totalPassages"] >= 1
    passage_id = overview["nextPassage"]["id"]
    assert passage_id == "demo-reading-1"

    # 2. Save attempt with 1 wrong answer + blind marks + question reason.
    saved = save_passage_state(
        passage_id,
        {
            "gradingMode": "submit_all",
            "graded": True,
            "elapsedMs": 125000,
            "answers": {
                "demo-r1-q1": "A",
                "demo-r1-q2": "B",
                "demo-r1-q3": "A",
            },
            "textMarks": [
                {
                    "id": "m-curb",
                    "scope": "word",
                    "text": "curb",
                    "paragraphIndex": 1,
                    "sentenceIndex": 0,
                    "startTokenIndex": 14,
                    "endTokenIndex": 14,
                    "sentenceText": "Recently, however, rising shipping fuel costs and overcrowded warehouses have forced some major retailers to curb free returns by introducing modest restocking fees.",
                    "reasons": ["熟词僻义"],
                    "note": "以为是禁止",
                }
            ],
            "questionMarks": {
                "demo-r1-q1": {
                    "reasons": ["同义替换没认出", "掉进选项坑"],
                    "note": "漏看了 some",
                    "uncertain": False,
                }
            },
        },
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert saved["summary"]["wrongCount"] == 1
    assert saved["summary"]["status"] == "needs_remediation"

    # 3. Export external AI prompt pack with evidence & marks.
    pack = export_passage_ai_pack(
        passage_id,
        mode="both",
        max_drills=4,
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert pack["wrongCount"] == 1
    assert pack["markCount"] == 1
    assert "curb" in pack["promptText"]
    assert "熟词僻义" in pack["promptText"]

    # 4. Import external AI response wrapped in markdown code fence.
    ai_json = {
        "schema": "english-remediation.v1",
        "roundNumber": 1,
        "explanations": {
            "marks": [
                {
                    "markId": "m-curb",
                    "contextMeaning": "遏制/限制（对应选项 limit，非全面禁止）",
                    "structureSkeleton": "",
                }
            ],
            "questions": [
                {
                    "questionId": "demo-r1-q1",
                    "evidenceSentence": "forced some major retailers to curb free returns",
                    "distractorTrap": "范围绝对化：curb 被偷换成 Ban all",
                    "summary": "注意限定词与程度动词的同义替换。",
                }
            ],
        },
        "drills": [
            {
                "id": "r1-span",
                "stage": "R1",
                "type": "span_select",
                "targetLayers": ["L2"],
                "title": "点出主谓宾核心词",
                "prompt": "点击句中主干关键词",
                "payload": {
                    "mode": "tokens",
                    "text": "Rising costs forced retailers to curb returns.",
                    "correctIndices": [1, 2, 3, 5, 6],
                },
                "explanation": "costs forced retailers to curb returns.",
            },
            {
                "id": "r2-mcq",
                "stage": "R2",
                "type": "single_choice",
                "targetLayers": ["L1", "L4"],
                "title": "换话题排雷：航空行李费",
                "prompt": "What have a handful of airlines begun to do?",
                "passage": "Faced with tighter cabin space, a handful of airlines have moved to rein in free carry-on bags by adding small gate fees.",
                "payload": {
                    "options": [
                        {"id": "A", "text": "Prohibit all passengers from bringing carry-on luggage."},
                        {"id": "B", "text": "Restrict free carry-on bags through modest fees."},
                    ],
                    "answer": "B",
                },
                "explanation": "rein in = curb = restrict，A 项把少数限制偷换为全部禁止。",
            },
        ],
    }
    imported = import_passage_ai_response(
        passage_id,
        f"```json\n{json.dumps(ai_json, ensure_ascii=False)}\n```",
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert imported["imported"]["attachedMarkExplanations"] == 1
    assert imported["imported"]["attachedQuestionExplanations"] == 1
    assert imported["imported"]["drillCount"] == 2
    round_id = imported["imported"]["roundId"]
    assert round_id is not None

    # 5. Complete R1 + R2 drills -> flips passage to mastered!
    completed = update_remediation_round(
        passage_id,
        round_id,
        results={"r1-span": True, "r2-mcq": True},
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert completed["summary"]["status"] == "mastered"

    # 6. Independent review pool captured both the marked word and wrong-question trap.
    pool = get_review_pool(only_due=False, store_path=store_path)
    assert pool["totalCount"] == 2
    rated = rate_review_pool_item(pool["items"][0]["id"], "good", store_path=store_path)
    assert rated["item"]["reps"] == 1

    # 7. Reset for second run archives history and preserves AI question & text mark explanations.
    rerun = reset_passage_for_second_run(
        passage_id,
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert rerun["summary"]["status"] == "unstarted"
    assert rerun["summary"]["markCount"] == 0
    assert rerun["summary"]["historyCount"] == 1
    assert rerun["attempt"]["questionMarks"]["demo-r1-q1"]["aiDistractorTrap"]
    assert len(rerun["attempt"]["textMarks"]) == 1
    assert rerun["attempt"]["textMarks"][0]["archivedFromPriorRun"] is True
    assert rerun["attempt"]["textMarks"][0]["aiExplanation"]["contextMeaning"]


def test_import_custom_reading_passage_and_schedule(tmp_path: Path):
    store_path = tmp_path / "english-practice" / "store.json"
    cloze_path = tmp_path / "english-cloze" / "corpus.json"
    raw = json.dumps(
        {
            "year": 2022,
            "kind": "reading",
            "slot": "Text 1",
            "title": "2022 Text 1 Sample",
            "paragraphs": ["Paragraph one text.", "Paragraph two text."],
            "questions": [
                {
                    "number": 21,
                    "prompt": "What is paragraph one about?",
                    "options": {"A": "Opt A", "B": "Opt B", "C": "Opt C", "D": "Opt D"},
                    "answer": "A",
                }
            ],
        }
    )
    res = import_practice_passages(raw, store_path=store_path, cloze_corpus_path=cloze_path)
    assert res["importedCount"] == 1
    detail = get_passage_detail(res["importedIds"][0], store_path=store_path, cloze_corpus_path=cloze_path)
    assert detail["passage"]["year"] == 2022

    sched_good = schedule_next_review(rating="good", current_reps=0, current_interval=1, current_lapses=0, today=date(2026, 11, 30))
    assert sched_good["dueDate"] == "2026-12-01"
    sched_again = schedule_next_review(rating="again", current_reps=3, current_interval=7, current_lapses=0, today=date(2026, 11, 30))
    assert sched_again["reps"] == 0
    assert sched_again["lapses"] == 1
