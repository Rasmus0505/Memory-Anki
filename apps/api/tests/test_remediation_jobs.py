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

    def fake_generate(provider, *, prompt, ai_options=None, reasoning_effort=None, release_db=None):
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
        ai_options=None,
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
