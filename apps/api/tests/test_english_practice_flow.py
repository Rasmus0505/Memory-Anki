from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from memory_anki.modules.english.application.practice_flow_service import (
    get_passage_detail,
    get_practice_overview,
    get_review_pool,
    import_practice_passages,
    rate_review_pool_item,
    reset_passage_for_second_run,
    save_passage_state,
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


def test_full_practice_blind_mark_and_review_pool_flow(tmp_path: Path):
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

    # 6. Independent review pool captured both the marked word and wrong-question trap.
    pool = get_review_pool(only_due=False, store_path=store_path)
    assert pool["totalCount"] == 2
    rated = rate_review_pool_item(pool["items"][0]["id"], "good", store_path=store_path)
    assert rated["item"]["reps"] == 1

    # 7. Reset for second run archives history; marks start fresh (only AI-explained marks used to carry over).
    rerun = reset_passage_for_second_run(
        passage_id,
        store_path=store_path,
        cloze_corpus_path=cloze_path,
    )
    assert rerun["summary"]["status"] == "unstarted"
    assert rerun["summary"]["markCount"] == 0
    assert rerun["summary"]["historyCount"] == 1
    assert rerun["attempt"]["textMarks"] == []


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

    sched_good = schedule_next_review(
        rating="good", current_reps=0, current_interval=1, current_lapses=0, today=date(2026, 11, 30)
    )
    assert sched_good["dueDate"] == "2026-12-01"
    sched_again = schedule_next_review(
        rating="again", current_reps=3, current_interval=7, current_lapses=0, today=date(2026, 11, 30)
    )
    assert sched_again["reps"] == 0
    assert sched_again["lapses"] == 1
