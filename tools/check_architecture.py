"""Memory Anki architectural invariants & anti-regression gate.

Streamlined to enforce real data-safety, purity, portability, and anti-regression
guardrails without carrying thousands of lines of checks for already-deleted files.
"""

from __future__ import annotations

import ast
import json
import re
from pathlib import Path
from typing import Iterable

REPO_ROOT = Path(__file__).resolve().parents[1]
WEB_ROOT = REPO_ROOT / "apps" / "web"
WEB_SRC = WEB_ROOT / "src"
API_SRC = REPO_ROOT / "apps" / "api" / "src" / "memory_anki"
ALEMBIC_VERSIONS = REPO_ROOT / "apps" / "api" / "alembic" / "versions"
STORAGE_LAYOUT_PATH = REPO_ROOT / "apps" / "api" / "storage-layout.json"
COLOR_LITERAL_BASELINE_PATH = REPO_ROOT / "docs" / "architecture" / "color-literal-baseline.json"

MAX_WEB_FILE_LINES = 750
MAX_API_FILE_LINES = 800
MAX_STUDY_ENGINE_FILE_LINES = 450

# Deleted AI & retired legacy modules that must NEVER be recreated by future edits/AIs.
REMOVED_ENTRY_PATHS: tuple[str, ...] = (
    # Single AI model policy (2026-12-01): only gpt-6.1-sol for quiz-flow remediation & AI ask
    "apps/api/src/memory_anki/modules/ai_learning",
    "apps/api/src/memory_anki/modules/batch_generation",
    "apps/api/src/memory_anki/modules/english_reading",
    "apps/api/src/memory_anki/modules/pdf_library",
    "apps/api/src/memory_anki/modules/produce/application/mindmap_ai_split",
    "apps/api/src/memory_anki/modules/produce/application/mindmap_ai_split_service.py",
    "apps/api/src/memory_anki/modules/produce/application/mindmap_import",
    "apps/api/src/memory_anki/modules/quiz/application/ai_service.py",
    "apps/api/src/memory_anki/modules/quiz/application/generation",
    "apps/api/src/memory_anki/modules/quiz/presentation/workspace_router.py",
    "apps/api/src/memory_anki/infrastructure/llm/gateway.py",
    "apps/api/src/memory_anki/infrastructure/llm/external_ai_call_logs.py",
    "apps/api/src/memory_anki/modules/english/infrastructure/dashscope_gateway.py",
    "apps/api/src/memory_anki/modules/english/application/task_service.py",
    "apps/api/src/memory_anki/modules/english/application/practice_ai_generation.py",
    "apps/api/src/memory_anki/modules/content/application/peg_association_service.py",
    "apps/api/src/memory_anki/modules/settings/application/ai_model_registry.py",
    "apps/api/src/memory_anki/modules/settings/application/ai_custom_providers.py",
    "apps/api/src/memory_anki/modules/settings/application/ai_prompt_composition.py",
    "apps/api/src/memory_anki/modules/settings/application/ai_prompt_templates",
    "apps/api/src/memory_anki/platform/application/prompt_catalog.py",
    "apps/web/src/modules/english-reading",
    "apps/web/src/pages/create/BatchGenerationWorkspacePage.tsx",
    # Retired dual-track / progress / debug subsystems (2026-12 slimming)
    "apps/web/src/widgets/freestyle-scope-quiz",
    "apps/web/src/modules/practice",
    "apps/web/src/modules/dashboard",
    "apps/web/src/modules/exam",
    "apps/web/src/shared/debug",
    "apps/web/src/app/dev",
    "apps/api/src/memory_anki/modules/practice",
    "apps/api/src/memory_anki/modules/dashboard",
    "apps/api/src/memory_anki/modules/exam",
    "apps/api/src/memory_anki/modules/study/application/legacy_op_mirror.py",
    "apps/api/src/memory_anki/modules/memory/application/unit_reconcile_scheduler.py",
    "apps/api/src/memory_anki/infrastructure/db/_tables/batch_generation.py",
    "apps/api/src/memory_anki/infrastructure/db/_tables/quiz_generation.py",
    # Legacy FSD folders
    "apps/web/src/features",
    "apps/web/src/entities",
)

BASELINE_OVERSIZED_FILES: set[str] = {
    "apps/web/src/shared/ui/mindmap-canvas/layout.ts",
    "apps/web/src/shared/ui/mindmap-canvas/useMindMapCanvasState.ts",
    "apps/web/src/shared/ui/mindmap-canvas/useMindMapViewport.ts",
    "apps/web/src/widgets/palace-memory-lookup/PalaceMemoryLookupDialog.tsx",
    "apps/web/src/modules/memory/domain/review-entity/model/review-flow-tree.ts",
    "apps/web/src/shared/components/ui/dialog.tsx",
    "apps/api/src/memory_anki/modules/memory/application/unit_review_service.py",
}

DESTRUCTIVE_MIGRATION_ALLOW_MARKER = "memory-anki: allow-destructive-migration"
DESTRUCTIVE_MIGRATION_PATTERNS: dict[str, str] = {
    "op.drop_column(": "drop columns",
    "drop column ": "drop columns",
    "op.drop_table(": "drop tables",
    "drop table ": "drop tables",
    "op.alter_column(": "alter existing columns",
    "alter column ": "alter existing columns",
    "rename column ": "rename columns",
    "op.rename_table(": "rename tables",
    "rename table ": "rename tables",
}
HISTORICAL_DESTRUCTIVE_UPGRADE_EXCEPTIONS: set[str] = {
    "0003_reset_english_reading_dictionary_cache.py",
    "0005_relax_palace_quiz_question_palace_owner.py",
    "0017_soft_delete_palaces_and_quiz_questions.py",
    "0020_ai_quality_engineering.py",
    "0021_remove_mindmap_view_preferences.py",
    "0028_remove_focus_practice.py",
    "0039_unify_fsrs_drop_legacy_schedules.py",
    "0044_english_reading_gap_loop.py",
    "0049_permanent_mark_review_units.py",
    "0051_remove_node_review_history.py",
    "0056_remove_legacy_ai_prompt_storage.py",
    "0085_remove_review_unit_fsrs_shadow.py",
    "0088_remove_quiz_question_variants.py",
    "0090_remove_reminders.py",
    "0094_single_ai_model.py",
}

REQUIRED_STORAGE_ROOTS = {
    "learning": "学习数据",
    "attachments": "学科附件",
    "cache": "日志缓存",
}
REQUIRED_STORAGE_KEYS = {
    "database",
    "attachments",
    "english",
    "english_reading",
    "import_jobs",
    "ai_call_logs",
    "backups_full",
    "backups_rescue",
    "runtime_active_instances",
    "migration_state",
}

# Raw colour literals outside design tokens (verified by tools/test_color_literal_ratchet.py).
COLOR_LITERAL_PATTERNS = (
    re.compile(r"(?<![\w&/-])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b"),
    re.compile(r"\b(?:hsla?|rgba?|oklch|oklab)\(\s*[\d.]"),
    re.compile(
        r"\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|decoration|accent|caret|divide)-"
        r"(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|"
        r"fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b"
    ),
)
COLOR_TOKEN_SOURCE = "apps/web/src/styles/foundation.css"

PERSONAL_PATH_RE = re.compile(r"(?:[A-Za-z]:[/\\]{1,2}(?:Users|GITHUB|MemoryAnkiRebuild)[/\\]|/Users/[^/\s]+/)")
SHARED_FORBIDDEN_IMPORTS = ("@/app/", "@/pages/", "@/widgets/", "@/modules/", "@/features/", "@/entities/")
WEBGL_PACKAGES = ("three", "gsap", "canvas-confetti")
STUDY_ENGINE_FORBIDDEN_IMPORTS = (
    "sqlalchemy",
    "fastapi",
    "starlette",
    "memory_anki.infrastructure",
    "memory_anki.app",
    "memory_anki.core.config",
)


def iter_files(root: Path, suffixes: tuple[str, ...]) -> Iterable[Path]:
    if not root.exists():
        return []
    out: list[Path] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix not in suffixes:
            continue
        if any(part in {"node_modules", "__pycache__", "dist", ".git"} for part in path.parts):
            continue
        out.append(path)
    return out


def is_frontend_test_file(name: str) -> bool:
    return (
        ".test." in name or ".spec." in name or "test-support" in name or "testHelpers" in name or "testUtils" in name
    )


def count_color_literals(text: str) -> int:
    return sum(len(pattern.findall(text)) for pattern in COLOR_LITERAL_PATTERNS)


def scan_color_literals() -> dict[str, int]:
    counts: dict[str, int] = {}
    for path in iter_files(WEB_SRC, (".ts", ".tsx", ".css")):
        relative = path.relative_to(REPO_ROOT).as_posix()
        if relative == COLOR_TOKEN_SOURCE or ".test." in relative or "/test/" in relative:
            continue
        count = count_color_literals(path.read_text(encoding="utf-8", errors="ignore"))
        if count:
            counts[relative] = count
    return counts


def check_color_literal_ratchet(errors: list[str]) -> None:
    if not COLOR_LITERAL_BASELINE_PATH.exists():
        errors.append(
            f"{COLOR_LITERAL_BASELINE_PATH.relative_to(REPO_ROOT).as_posix()}: colour literal baseline is required."
        )
        return
    try:
        baseline = json.loads(COLOR_LITERAL_BASELINE_PATH.read_text(encoding="utf-8"))
        if not isinstance(baseline, dict) or any(
            not isinstance(relative, str) or not relative.strip() or type(count) is not int or count <= 0
            for relative, count in baseline.items()
        ):
            raise ValueError("expected a path-to-positive-integer object")
    except (OSError, ValueError) as exc:
        errors.append(f"{COLOR_LITERAL_BASELINE_PATH.name}: invalid colour literal baseline: {exc}")
        return
    counts = scan_color_literals()
    for relative, count in sorted(counts.items()):
        allowed = int(baseline.get(relative, 0))
        if count > allowed:
            errors.append(
                f"{relative}: {count} raw colour literals (baseline {allowed}); use a design token "
                f"from {COLOR_TOKEN_SOURCE} instead of hex / hsl() / rgb() / Tailwind palette classes."
            )
    for relative, allowed in sorted(baseline.items()):
        count = counts.get(relative, 0)
        if count < int(allowed):
            errors.append(
                f"{relative}: now {count} raw colour literals, baseline says {allowed}; lower the entry in "
                f"{COLOR_LITERAL_BASELINE_PATH.relative_to(REPO_ROOT).as_posix()} (delete it at 0)."
            )


def check_removed_features_stay_deleted(errors: list[str]) -> None:
    for rel in REMOVED_ENTRY_PATHS:
        if (REPO_ROOT / rel).exists():
            errors.append(f"{rel}: retired module/file must stay deleted.")


def check_forward_compatible_migrations(errors: list[str]) -> None:
    if not ALEMBIC_VERSIONS.exists():
        return
    for path in sorted(ALEMBIC_VERSIONS.glob("*.py")):
        if path.name in HISTORICAL_DESTRUCTIVE_UPGRADE_EXCEPTIONS:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if DESTRUCTIVE_MIGRATION_ALLOW_MARKER in text:
            continue
        upgrade_part = text.split("def downgrade(", 1)[0].lower()
        for pattern, desc in DESTRUCTIVE_MIGRATION_PATTERNS.items():
            if pattern in upgrade_part:
                errors.append(
                    f"alembic/versions/{path.name}: upgrade attempts to {desc} without "
                    f"`{DESTRUCTIVE_MIGRATION_ALLOW_MARKER}`."
                )
                break


def check_study_engine_purity(errors: list[str]) -> None:
    engine_dir = API_SRC / "modules" / "study_engine"
    if not engine_dir.exists():
        return
    for path in sorted(engine_dir.rglob("*.py")):
        rel = path.relative_to(REPO_ROOT).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        lines = text.splitlines()
        if len(lines) > MAX_STUDY_ENGINE_FILE_LINES:
            errors.append(f"{rel}: {len(lines)} lines exceeds study_engine limit {MAX_STUDY_ENGINE_FILE_LINES}.")
        try:
            tree = ast.parse(text)
        except SyntaxError as exc:
            errors.append(f"{rel}: syntax error: {exc}")
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    if any(alias.name == f or alias.name.startswith(f"{f}.") for f in STUDY_ENGINE_FORBIDDEN_IMPORTS):
                        errors.append(f"{rel}: study_engine must not import {alias.name}.")
            elif isinstance(node, ast.ImportFrom) and node.module:
                if any(node.module == f or node.module.startswith(f"{f}.") for f in STUDY_ENGINE_FORBIDDEN_IMPORTS):
                    errors.append(f"{rel}: study_engine must not import {node.module}.")
        if "datetime.now(" in text or "date.today(" in text:
            errors.append(f"{rel}: study_engine must not read wall clock; pass `now`/`today` explicitly.")


def check_e2e_hermetic(errors: list[str]) -> None:
    e2e_dir = WEB_ROOT / "e2e"
    if not e2e_dir.exists():
        return
    for path in sorted(e2e_dir.glob("*.spec.ts")):
        rel = path.relative_to(REPO_ROOT).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        if "from './fixtures'" not in text and 'from "./fixtures"' not in text:
            errors.append(f"{rel}: E2E specs must import test/expect from './fixtures'.")
        if "127.0.0.1:8012" in text or "localhost:8012" in text:
            errors.append(f"{rel}: E2E specs must not target the live 8012 service.")


def check_runtime_data_ignored(errors: list[str]) -> None:
    gi = REPO_ROOT / ".gitignore"
    if not gi.exists():
        errors.append(".gitignore is missing.")
        return
    lines = {line.strip() for line in gi.read_text(encoding="utf-8", errors="ignore").splitlines()}
    for required in ("/runtime-data/", "*.db", ".env", "/local-config/*.local.json", "/原版/"):
        if required not in lines:
            errors.append(f".gitignore: missing required ignore rule `{required}`.")


def check_tool_personal_paths(errors: list[str]) -> None:
    tools_dir = REPO_ROOT / "tools"
    if not tools_dir.exists():
        return
    for path in iter_files(tools_dir, (".py", ".ps1", ".bat")):
        rel = path.relative_to(REPO_ROOT).as_posix()
        if rel in {"tools/check_architecture.py", "tools/test_check_architecture.py"} or rel.startswith(
            "tools/_local/"
        ):
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if PERSONAL_PATH_RE.search(text):
            errors.append(f"{rel}: hardcoded personal filesystem path is forbidden.")


def check_no_webgl_in_react_bundle(errors: list[str]) -> None:
    pkg_path = WEB_ROOT / "package.json"
    if not pkg_path.exists():
        return
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
    for banned in WEBGL_PACKAGES:
        if banned in deps:
            errors.append(f"apps/web/package.json: banned visual dependency `{banned}` must not be installed.")


def check_shared_layer_purity(errors: list[str]) -> None:
    shared_dir = WEB_SRC / "shared"
    if not shared_dir.exists():
        return
    baseline_shared_module_imports = {"apps/web/src/shared/preferences/clientPreferences.ts"}
    for path in iter_files(shared_dir, (".ts", ".tsx")):
        if is_frontend_test_file(path.name):
            continue
        rel = path.relative_to(REPO_ROOT).as_posix()
        if rel in baseline_shared_module_imports:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for forbidden in SHARED_FORBIDDEN_IMPORTS:
            if f"'{forbidden}" in text or f'"{forbidden}' in text:
                errors.append(f"{rel}: shared layer must not import `{forbidden}*`.")
                break


def check_storage_layout_contract(errors: list[str]) -> None:
    if not STORAGE_LAYOUT_PATH.exists():
        errors.append("apps/api/storage-layout.json is missing.")
        return
    data = json.loads(STORAGE_LAYOUT_PATH.read_text(encoding="utf-8"))
    roots = data.get("roots") or {}
    for k, expected in REQUIRED_STORAGE_ROOTS.items():
        if roots.get(k) != expected:
            errors.append(f"storage-layout.json: root `{k}` must be `{expected}`.")
    keys = {item.get("key") for item in (data.get("managed_items") or []) if isinstance(item, dict)}
    missing = sorted(REQUIRED_STORAGE_KEYS - keys)
    if missing:
        errors.append(f"storage-layout.json: missing required keys: {', '.join(missing)}.")


def check_file_sizes(errors: list[str]) -> None:
    for path in iter_files(WEB_SRC, (".ts", ".tsx")):
        if is_frontend_test_file(path.name):
            continue
        rel = path.relative_to(REPO_ROOT).as_posix()
        if rel in BASELINE_OVERSIZED_FILES:
            continue
        count = len(path.read_text(encoding="utf-8", errors="ignore").splitlines())
        if count > MAX_WEB_FILE_LINES:
            errors.append(f"{rel}: {count} lines exceeds limit {MAX_WEB_FILE_LINES}.")

    for path in iter_files(API_SRC, (".py",)):
        rel = path.relative_to(REPO_ROOT).as_posix()
        if rel in BASELINE_OVERSIZED_FILES:
            continue
        count = len(path.read_text(encoding="utf-8", errors="ignore").splitlines())
        if count > MAX_API_FILE_LINES:
            errors.append(f"{rel}: {count} lines exceeds limit {MAX_API_FILE_LINES}.")

    for rel in sorted(BASELINE_OVERSIZED_FILES):
        p = REPO_ROOT / rel
        if not p.exists():
            errors.append(f"{rel}: listed in BASELINE_OVERSIZED_FILES but file does not exist.")


def main() -> int:
    errors: list[str] = []
    check_removed_features_stay_deleted(errors)
    check_forward_compatible_migrations(errors)
    check_study_engine_purity(errors)
    check_e2e_hermetic(errors)
    check_runtime_data_ignored(errors)
    check_tool_personal_paths(errors)
    check_no_webgl_in_react_bundle(errors)
    check_shared_layer_purity(errors)
    check_storage_layout_contract(errors)
    check_file_sizes(errors)
    if COLOR_LITERAL_BASELINE_PATH.exists():
        check_color_literal_ratchet(errors)

    if errors:
        print("Architecture check failed:")
        for error in errors:
            print(f"- {error}")
        return 1

    print("Architecture check passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
