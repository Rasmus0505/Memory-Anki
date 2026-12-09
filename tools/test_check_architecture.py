"""Focused tests for tools/check_architecture.py invariants."""

from __future__ import annotations

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "check_architecture", Path(__file__).with_name("check_architecture.py")
)
assert spec is not None and spec.loader is not None
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def test_architecture_gate_passes_on_repo() -> None:
    assert gate.main() == 0


def test_removed_features_guard_blocks_recreation(tmp_path: Path, monkeypatch) -> None:
    target = tmp_path / "apps/web/src/widgets/freestyle-scope-quiz"
    target.mkdir(parents=True)
    monkeypatch.setattr(gate, "REPO_ROOT", tmp_path)
    errors: list[str] = []
    gate.check_removed_features_stay_deleted(errors)
    assert any("freestyle-scope-quiz" in e for e in errors)


def test_destructive_migration_requires_marker(tmp_path: Path, monkeypatch) -> None:
    vers = tmp_path / "versions"
    vers.mkdir()
    (vers / "9999_bad.py").write_text("def upgrade():\n    op.drop_table('palaces')\n", encoding="utf-8")
    monkeypatch.setattr(gate, "ALEMBIC_VERSIONS", vers)
    errors: list[str] = []
    gate.check_forward_compatible_migrations(errors)
    assert len(errors) == 1 and "drop tables" in errors[0]

    (vers / "9999_bad.py").write_text(
        f"# {gate.DESTRUCTIVE_MIGRATION_ALLOW_MARKER}\ndef upgrade():\n    op.drop_table('palaces')\n",
        encoding="utf-8",
    )
    errors = []
    gate.check_forward_compatible_migrations(errors)
    assert errors == []


def test_study_engine_purity_rejects_sqlalchemy_and_clock(tmp_path: Path, monkeypatch) -> None:
    eng = tmp_path / "apps/api/src/memory_anki/modules/study_engine"
    eng.mkdir(parents=True)
    (eng / "bad.py").write_text("import sqlalchemy\nx = datetime.now()\n", encoding="utf-8")
    monkeypatch.setattr(gate, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(gate, "API_SRC", tmp_path / "apps/api/src/memory_anki")
    errors: list[str] = []
    gate.check_study_engine_purity(errors)
    assert any("sqlalchemy" in e for e in errors)
    assert any("wall clock" in e for e in errors)


def test_shared_layer_purity_rejects_business_imports(tmp_path: Path, monkeypatch) -> None:
    shared = tmp_path / "apps/web/src/shared"
    shared.mkdir(parents=True)
    (shared / "leak.ts").write_text("import { x } from '@/modules/content/public'\n", encoding="utf-8")
    monkeypatch.setattr(gate, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(gate, "WEB_SRC", tmp_path / "apps/web/src")
    errors: list[str] = []
    gate.check_shared_layer_purity(errors)
    assert len(errors) == 1 and "@/modules/" in errors[0]


def test_e2e_hermetic_rejects_live_port(tmp_path: Path, monkeypatch) -> None:
    e2e = tmp_path / "apps/web/e2e"
    e2e.mkdir(parents=True)
    (e2e / "bad.spec.ts").write_text("await page.goto('http://127.0.0.1:8012/freestyle')\n", encoding="utf-8")
    monkeypatch.setattr(gate, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(gate, "WEB_ROOT", tmp_path / "apps/web")
    errors: list[str] = []
    gate.check_e2e_hermetic(errors)
    assert len(errors) == 2
