"""U 盘搬运箱: two computers take turns, the USB only carries snapshots."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from memory_anki.core import usb_courier
from memory_anki.core.usb_courier import (
    DB_RELATIVE,
    META_NAME,
    META_NEXT_NAME,
    Courier,
    usb_fingerprint,
)

REVISION = "0094_single_ai_model"


def _make_db(path: Path, answers: int, *, revision: str = REVISION) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE IF NOT EXISTS alembic_version (version_num TEXT)")
    con.execute("DELETE FROM alembic_version")
    con.execute("INSERT INTO alembic_version VALUES (?)", (revision,))
    con.execute("CREATE TABLE IF NOT EXISTS question_attempt (id INTEGER PRIMARY KEY, answered_at TEXT)")
    for _ in range(answers):
        con.execute("INSERT INTO question_attempt (answered_at) VALUES ('2026-12-01')")
    con.commit()
    con.close()


def _answers(path: Path) -> int:
    con = sqlite3.connect(path)
    try:
        return con.execute("SELECT COUNT(*) FROM question_attempt").fetchone()[0]
    finally:
        con.close()


def _study(courier: Courier, answers: int = 1) -> None:
    _make_db(courier.db_path, answers)
    courier.mark_dirty()


@pytest.fixture()
def usb(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "usb" / "memory anki data"
    root.parent.mkdir(parents=True)
    monkeypatch.setenv(usb_courier.COURIER_DIR_ENV, str(root))
    return root


def _device(tmp_path: Path, name: str) -> Courier:
    home = tmp_path / name
    courier = Courier(home, home / DB_RELATIVE, device_name=name)
    return courier


def test_two_computers_take_turns(tmp_path, usb):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    (desk.app_home / "学科附件").mkdir(parents=True)
    (desk.app_home / "学科附件" / "a.pdf").write_bytes(b"pdf")
    assert desk.prepare_on_startup().state == "pending"  # empty stick
    assert desk.export() is True
    assert desk.status.state == "synced"
    assert not (usb / "学习数据" / "memory_palace.db-wal").exists()
    assert json.loads((usb / META_NAME).read_text(encoding="utf-8"))["device_name"] == "desk"

    laptop = _device(tmp_path, "laptop")  # fresh device: seeds from the USB
    assert laptop.prepare_on_startup().state == "synced"
    assert _answers(laptop.db_path) == 5
    assert (laptop.app_home / "学科附件" / "a.pdf").read_bytes() == b"pdf"

    _study(laptop, 3)
    assert laptop.export() is True

    desk_again = _device(tmp_path, "desk")  # desk restarts, had nothing new
    assert desk_again.prepare_on_startup().state == "synced"
    assert _answers(desk_again.db_path) == 8
    # A safety copy of the replaced local database is kept.
    assert list((desk_again.app_home / "日志缓存" / "courier").glob("*before-startup-import.db"))


def test_both_studied_is_a_conflict_and_nothing_is_overwritten(tmp_path, usb):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    laptop = _device(tmp_path, "laptop")
    laptop.prepare_on_startup()

    _study(desk, 1)  # desk studied after the stick was pulled
    _study(laptop, 2)
    laptop.export()

    desk_again = _device(tmp_path, "desk")
    status = desk_again.prepare_on_startup()
    assert status.state == "conflict"
    assert _answers(desk_again.db_path) == 6  # local untouched
    assert desk_again.export() is False  # never overwrites the other computer's data
    assert _answers(usb / DB_RELATIVE) == 7

    assert desk_again.keep_local() is True
    assert _answers(usb / DB_RELATIVE) == 6
    assert list((desk_again.app_home / "日志缓存" / "courier").glob("*usb-before-overwrite.db"))


def test_conflict_resolved_by_loading_the_usb(tmp_path, usb):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    laptop = _device(tmp_path, "laptop")
    laptop.prepare_on_startup()
    _study(desk, 1)
    _study(laptop, 4)
    laptop.export()
    desk_again = _device(tmp_path, "desk")
    desk_again.prepare_on_startup()
    disposed = []
    desk_again.import_live(lambda: disposed.append(True))
    assert disposed
    assert _answers(desk_again.db_path) == 9
    assert desk_again.status.state == "synced"


def test_first_run_with_two_unknown_databases_asks(tmp_path, usb):
    _make_db(usb / DB_RELATIVE, 2)
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    assert desk.prepare_on_startup().state == "conflict"
    assert _answers(desk.db_path) == 5


def test_pull_between_snapshot_swap_and_meta_rename(tmp_path, usb):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    _study(desk, 1)
    desk.export()
    # Simulate the stick being pulled after the swap, before courier.json moved.
    final = json.loads((usb / META_NAME).read_text(encoding="utf-8"))
    (usb / META_NEXT_NAME).write_text(json.dumps(final), encoding="utf-8")
    (usb / META_NAME).write_text(json.dumps({**final, "generation": "old", "db_stat": {}}), encoding="utf-8")
    assert usb_fingerprint(usb) == final["generation"]
    again = _device(tmp_path, "desk")
    assert again.prepare_on_startup().state == "synced"


def test_older_program_refuses_newer_snapshot(tmp_path, usb):
    _make_db(usb / DB_RELATIVE, 2, revision="9999_from_the_future")
    laptop = _device(tmp_path, "laptop")
    assert laptop.prepare_on_startup().state == "needs_update"
    assert not laptop.db_path.exists()


def test_usb_written_by_old_checkout_is_picked_up(tmp_path, usb):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    laptop = _device(tmp_path, "laptop")
    laptop.prepare_on_startup()
    # An older checkout on the laptop wrote the USB database directly.
    _make_db(usb / DB_RELATIVE, 2)
    again = _device(tmp_path, "desk")
    assert again.prepare_on_startup().state == "synced"
    assert _answers(again.db_path) == 7


def test_usb_plugged_in_later_with_newer_data(tmp_path, usb, monkeypatch):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    laptop = _device(tmp_path, "laptop")
    laptop.prepare_on_startup()
    _study(laptop, 1)
    laptop.export()
    desk.poll_usb()
    assert desk.status.state == "usb_newer"


def test_unplugged_stick_keeps_records_pending(tmp_path, usb, monkeypatch):
    desk = _device(tmp_path, "desk")
    _make_db(desk.db_path, 5)
    desk.prepare_on_startup()
    desk.export()
    monkeypatch.setenv(usb_courier.COURIER_DIR_ENV, "off")
    _study(desk, 1)
    assert desk.export() is False
    assert desk.state.dirty is True
    reloaded = _device(tmp_path, "desk")
    assert reloaded.state.dirty is True  # survives a power cut


def test_config_pointing_at_usb_moves_to_local_disk(tmp_path, monkeypatch):
    from memory_anki.core import local_config

    config = tmp_path / "memory-anki.local.json"
    config.write_text(json.dumps({"device_id": "x", "local_app_home": "vol:MemoryAnki/memory anki data"}), encoding="utf-8")
    monkeypatch.setattr(local_config, "resolve_local_config_path", lambda **_: config)
    target = tmp_path / "local-home"
    monkeypatch.setattr(usb_courier, "local_home_for_removable_config", lambda: target)
    moved = usb_courier.relocate_usb_local_config()
    assert moved == target
    assert json.loads(config.read_text(encoding="utf-8"))["local_app_home"] == str(target.resolve())
    assert (target / usb_courier.SEED_MARKER_NAME).exists()
    assert usb_courier.relocate_usb_local_config() is None  # one-time
