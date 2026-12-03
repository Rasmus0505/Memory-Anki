from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from memory_anki.modules.settings.application.ai_settings import (
    resolve_ai_runtime,
    resolve_ai_runtime_chain,
)
from memory_anki.platform.application import ResolvedAiRuntime

from . import ai_call_log


class SettingsAiRuntimeProvider:
    """Session-bound adapter from the AI settings (providers → keys → models) to the platform port."""

    def __init__(self, session: Session | None) -> None:
        self._session = session

    def resolve(self) -> ResolvedAiRuntime:
        return resolve_ai_runtime(self._session)

    def resolve_all(
        self, route: dict[str, Any] | None = None, effort: str | None = None
    ) -> list[ResolvedAiRuntime]:
        return resolve_ai_runtime_chain(self._session, route, effort)

    def record_call(self, entry: dict[str, Any]) -> None:
        ai_call_log.append(entry)
