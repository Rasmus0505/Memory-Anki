from __future__ import annotations

import os
from pathlib import Path

from pydantic_settings import BaseSettings

from memory_anki.core.dotenv_compat import load_dotenv
from memory_anki.core.runtime_paths import (
    DATABASE_FILE_NAME,
    REPO_ROOT,
    STORAGE_ROOT_ATTACHMENTS,
    STORAGE_ROOT_CACHE,
    STORAGE_ROOT_LEARNING,
    resolve_app_home,
)
from memory_anki.core.storage_layout import get_managed_storage_items

load_dotenv()


# ---------------------------------------------------------------------------
# Environment-based settings
# ---------------------------------------------------------------------------

class EnvSettings(BaseSettings):
    """All settings that come from environment variables or .env files."""

    # extra="ignore": old .env files may still carry removed AI vendor keys.
    model_config = {"env_file": ".env", "env_file_encoding": "utf-8", "extra": "ignore"}

    # --- Remote access auth (03-01) ---
    MEMORY_ANKI_API_TOKEN: str | None = None


# Singleton – created once at import time.
_env = EnvSettings()


def get_env_settings() -> EnvSettings:
    """Recommended entry point for new environment-backed settings access."""
    return _env


# Re-export each setting as a module-level constant so existing imports work
# unchanged (e.g. `from memory_anki.core.config import MEMORY_ANKI_API_TOKEN`).
# 【冻结】以下 re-export 仅为兼容存量 import，禁止新增条目；新字段经 get_env_settings() 访问。
MEMORY_ANKI_API_TOKEN = _env.MEMORY_ANKI_API_TOKEN


# ---------------------------------------------------------------------------
# Path / directory constants (computed from APP_HOME, not from env vars)
# ---------------------------------------------------------------------------


def _resolve_app_home() -> tuple[Path, str]:
    resolution = resolve_app_home()
    return resolution.app_home, resolution.source


LEGACY_DATA_DIR = REPO_ROOT / "data"
APP_HOME, APP_HOME_SOURCE = _resolve_app_home()

# APP_HOME 下三个稳定根目录：学习数据 / 学科附件 / 日志缓存。
LEARNING_DIR = APP_HOME / STORAGE_ROOT_LEARNING
SUBJECT_ATTACHMENTS_DIR = APP_HOME / STORAGE_ROOT_ATTACHMENTS
CACHE_DIR = APP_HOME / STORAGE_ROOT_CACHE

DATA_DIR = LEARNING_DIR
DB_PATH = LEARNING_DIR / DATABASE_FILE_NAME
ENGLISH_DIR = LEARNING_DIR / "english"
ENGLISH_MEDIA_DIR = ENGLISH_DIR / "media"
ENGLISH_TASKS_DIR = ENGLISH_DIR / "tasks"

ATTACHMENTS_DIR = SUBJECT_ATTACHMENTS_DIR
SUBJECT_DOCUMENTS_DIR = ATTACHMENTS_DIR / "subjects"

IMPORT_JOBS_DIR = CACHE_DIR / "import_jobs"
RUNTIME_DIR = CACHE_DIR / "runtime"
BACKUPS_DIR = CACHE_DIR / "backups"
FULL_BACKUPS_DIR = BACKUPS_DIR / "full"
ROLLING_BACKUPS_DIR = BACKUPS_DIR / "rolling"
RESCUE_BACKUPS_DIR = BACKUPS_DIR / "rescue"
BACKUP_VERIFY_REPORTS_DIR = CACHE_DIR / "backup-verify-reports"

MIGRATION_STATE_PATH = APP_HOME / "migration-state.json"
DATABASE_URL = f"sqlite:///{DB_PATH}"
WEB_DIST_DIR = Path(os.environ["MEMORY_ANKI_WEB_DIST"]) if os.environ.get("MEMORY_ANKI_WEB_DIST") else None


# ---------------------------------------------------------------------------
# Application defaults (string dict used as runtime settings seed)
# ---------------------------------------------------------------------------

DEFAULTS = {
    "default_review_mode": "flashcard",
    "desired_retention": "0.90",
    "maximum_interval": "36500",
    "learning_steps": "10m,1h",
    "relearning_steps": "10m,1h",
    "enable_fuzzing": "false",
    "daily_new_limit": "20",
}


# ---------------------------------------------------------------------------
# Runtime directory bootstrap
# ---------------------------------------------------------------------------


def ensure_runtime_dirs() -> None:
    directories = {
        APP_HOME,
        LEARNING_DIR,
        SUBJECT_ATTACHMENTS_DIR,
        CACHE_DIR,
        DATA_DIR,
        ATTACHMENTS_DIR,
        SUBJECT_DOCUMENTS_DIR,
        IMPORT_JOBS_DIR,
        RUNTIME_DIR,
        ENGLISH_DIR,
        ENGLISH_MEDIA_DIR,
        ENGLISH_TASKS_DIR,
        FULL_BACKUPS_DIR,
        ROLLING_BACKUPS_DIR,
        RESCUE_BACKUPS_DIR,
        BACKUP_VERIFY_REPORTS_DIR,
    }
    for item in get_managed_storage_items():
        if item.kind == "directory":
            directories.add(item.absolute_path(APP_HOME))
        else:
            directories.add(item.absolute_path(APP_HOME).parent)
    for directory in directories:
        directory.mkdir(parents=True, exist_ok=True)
