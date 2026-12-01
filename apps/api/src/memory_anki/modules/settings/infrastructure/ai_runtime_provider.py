from __future__ import annotations

from sqlalchemy.orm import Session

from memory_anki.modules.settings.application.ai_settings import resolve_ai_runtime
from memory_anki.platform.application import ResolvedAiRuntime


class SettingsAiRuntimeProvider:
    """Session-bound adapter from the single AI setting to the platform port."""

    def __init__(self, session: Session | None) -> None:
        self._session = session

    def resolve(self) -> ResolvedAiRuntime:
        return resolve_ai_runtime(self._session)
