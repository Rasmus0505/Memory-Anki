from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[5]
APP_HOME_ENV = "MEMORY_ANKI_HOME"
APP_HOME_DIR_NAME = "MemoryAnki"
STORAGE_ROOT_LEARNING = "学习数据"
STORAGE_ROOT_ATTACHMENTS = "学科附件"
STORAGE_ROOT_CACHE = "日志缓存"
DATABASE_FILE_NAME = "memory_palace.db"


@dataclass(frozen=True, slots=True)
class AppHomeResolution:
    app_home: Path
    source: str


def _expand_path(value: str) -> Path:
    return Path(os.path.expandvars(value)).expanduser()


def default_app_home() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return _expand_path(local_app_data) / APP_HOME_DIR_NAME

    app_data = os.environ.get("APPDATA")
    if app_data:
        return _expand_path(app_data) / APP_HOME_DIR_NAME

    return Path.home() / ".memory-anki"


def default_device_storage() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    return (_expand_path(local_app_data) if local_app_data else Path.home()) / (
        APP_HOME_DIR_NAME if local_app_data else ".memory-anki"
    )


def resolve_app_home() -> AppHomeResolution:
    configured = os.environ.get(APP_HOME_ENV)
    if configured and configured.strip():
        return AppHomeResolution(_expand_path(configured.strip()), "env")
    from_local_config = _local_config_app_home()
    if from_local_config is not None:
        return AppHomeResolution(from_local_config, "local-config")
    return AppHomeResolution(default_app_home(), "default")


def _local_config_app_home() -> Path | None:
    """Prefer the operator-configured data directory over ``%LOCALAPPDATA%``.

    When ``local-config/memory-anki.local.json`` exists, its target (such as a
    ``vol:MemoryAnki/...`` USB volume) is the single source of truth: if that
    volume is unplugged or the config JSON is invalid, fail closed instead of
    silently falling back to a stale C:-drive database.
    """
    from memory_anki.core.local_config import load_local_runtime_config

    loaded = load_local_runtime_config(write_device_id=False)
    return loaded.local_app_home if loaded.config_exists else None


def get_app_home() -> Path:
    return resolve_app_home().app_home


def database_file_path(app_home: Path) -> Path:
    return Path(app_home) / STORAGE_ROOT_LEARNING / DATABASE_FILE_NAME


def resolve_database_file(app_home: Path) -> Path:
    # Always the database under the requested home. The experimental local
    # placement/handoff layer never rewrites this: a maintenance tool or test
    # that passes another ``app_home`` must not land on the active local DB.
    return database_file_path(app_home)


def resolve_existing_database_file(app_home: Path) -> Path:
    preferred = resolve_database_file(app_home)
    if preferred.exists():
        return preferred
    legacy = Path(app_home) / "data" / DATABASE_FILE_NAME
    if legacy.exists():
        return legacy
    return preferred


__all__ = [
    "APP_HOME_ENV",
    "AppHomeResolution",
    "DATABASE_FILE_NAME",
    "REPO_ROOT",
    "STORAGE_ROOT_ATTACHMENTS",
    "STORAGE_ROOT_CACHE",
    "STORAGE_ROOT_LEARNING",
    "database_file_path",
    "default_app_home",
    "default_device_storage",
    "get_app_home",
    "resolve_app_home",
    "resolve_database_file",
    "resolve_existing_database_file",
]
