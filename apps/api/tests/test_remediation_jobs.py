"""补漏后台任务与补漏航线文档：建任务、执行、失败重试、导入回写、多设备冲突。"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from memory_anki.infrastructure.db._tables.study import StudyRound
from memory_anki.modules.study.application import remediation_doc, remediation_jobs


@pytest.fixture()
def round_id(db_session):
    db_session.add(
        StudyRound(
            round_id="r1", workspace="primary", created_at=datetime.now(UTC).replace(tzinfo=None)
        )
    )
    db_session.commit()
    return "r1"


def test_job_runs_in_background_and_reports_outcome(
    db_session, session_factory, round_id, monkeypatch
):
    monkeypatch.setattr(remediation_jobs, "_enqueue", lambda ids: None)
    calls = []

    def fake_generate(provider, *, prompt, ai_options=None, reasoning_effort=None, release_db=None, **_):
        calls.append(prompt)
        if release_db:
            release_db()
        if "boom" in prompt:
            raise RuntimeError("模型超时")
        return '{"q": []}'

    monkeypatch.setattr("memory_anki.modules.quiz.api.generate_remediation", fake_generate)
    created = remediation_jobs.create_jobs(
        db_session,
        round_id=round_id,
        jobs=[
            {
                "prompt": "ok",
                "level": 1,
                "title": "R1 · 宫殿 A",
                "palace_id": 3,
                "source_question_ids": [7],
            },
            {"prompt": "boom", "level": 2, "title": "R2 · 宫殿 B"},
        ],
        effort="low",
    )
    assert [j["status"] for j in created] == ["queued", "queued"]
    for job in created:
        remediation_jobs._run_one(job["job_id"], session_factory=session_factory)
    db_session.expire_all()
    items = {j["title"]: j for j in remediation_jobs.list_jobs(db_session, round_id=round_id)}
    assert items["R1 · 宫殿 A"]["status"] == "succeeded"
    assert items["R1 · 宫殿 A"]["raw_text"] == '{"q": []}'
    assert items["R2 · 宫殿 B"]["status"] == "failed"
    assert "超时" in items["R2 · 宫殿 B"]["error"]

    retried = remediation_jobs.retry_job(db_session, job_id=items["R2 · 宫殿 B"]["job_id"])
    assert retried["status"] == "queued" and retried["error"] is None

    done = remediation_jobs.mark_imported(
        db_session, job_id=items["R1 · 宫殿 A"]["job_id"], count=4, note="插入 4 题"
    )
    assert done["imported_count"] == 4
    again = remediation_jobs.mark_imported(
        db_session, job_id=items["R1 · 宫殿 A"]["job_id"], count=9, note="x"
    )
    assert again["imported_count"] == 4  # 只记第一次导入


def test_remediation_doc_versioning(db_session, round_id):
    assert remediation_doc.read_doc(db_session, round_id) == {"version": 0, "doc": None, "legacy": None}
    remediation_doc.write_doc(
        db_session, round_id, base_version=0, doc={"questions": {}, "passed_unit_ids": ["u1"]}
    )
    with pytest.raises(remediation_doc.RemediationConflict) as conflict:
        remediation_doc.write_doc(db_session, round_id, base_version=0, doc={"questions": {"x": 1}})
    assert conflict.value.current["version"] == 1
    assert remediation_doc.read_doc(db_session, round_id)["doc"]["passed_unit_ids"] == ["u1"]


def test_same_wrong_question_same_level_is_not_generated_twice(db_session, round_id, monkeypatch):
    """两台设备 / 来回切出题方式时重复请求：同一道错题同一级只出一次，第二次直接拿回原任务。"""
    monkeypatch.setattr(remediation_jobs, "_enqueue", lambda ids: None)
    job = {"prompt": "p", "level": 1, "title": "R1", "palace_id": 3, "source_question_ids": [7, 8]}
    first = remediation_jobs.create_jobs(db_session, round_id=round_id, jobs=[job], effort=None)
    again = remediation_jobs.create_jobs(
        db_session,
        round_id=round_id,
        jobs=[{**job, "source_question_ids": [8]}, {**job, "level": 2, "source_question_ids": [8]}],
        effort=None,
    )
    assert again[-1]["job_id"] == first[0]["job_id"]
    assert [j["level"] for j in again] == [2, 1]
    assert len(remediation_jobs.list_jobs(db_session, round_id=round_id)) == 2
    # 导入过之后同一级可以再出（例如「重来」）。
    remediation_jobs.mark_imported(db_session, job_id=first[0]["job_id"], count=2, note="ok")
    db_session.query(remediation_jobs.RemediationJob).filter_by(job_id=first[0]["job_id"]).update(
        {"status": "succeeded"}
    )
    db_session.commit()
    third = remediation_jobs.create_jobs(db_session, round_id=round_id, jobs=[job], effort=None)
    assert third[0]["job_id"] != first[0]["job_id"]


def test_job_persists_sanitized_count_limit(db_session, round_id, monkeypatch):
    monkeypatch.setattr(remediation_jobs, "_enqueue", lambda ids: None)
    created = remediation_jobs.create_jobs(
        db_session,
        round_id=round_id,
        jobs=[
            {
                "prompt": "p1",
                "level": 1,
                "title": "R1 · 限额",
                "palace_id": 3,
                "source_question_ids": [11, 12],
                "count_limit": {"per_source": 9, "total": 50},
            },
            {
                "prompt": "p2",
                "level": 1,
                "title": "R1 · 不限",
                "palace_id": 4,
                "source_question_ids": [13],
            },
        ],
        effort=None,
    )
    by_title = {item["title"]: item for item in created}
    assert by_title["R1 · 限额"]["count_limit"] == {"per_source": 5, "total": 30}
    assert by_title["R1 · 不限"]["count_limit"] is None
    listed = {item["title"]: item for item in remediation_jobs.list_jobs(db_session, round_id=round_id)}
    assert listed["R1 · 限额"]["count_limit"] == {"per_source": 5, "total": 30}
