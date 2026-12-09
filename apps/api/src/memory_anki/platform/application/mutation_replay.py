from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from .mutations import MutationIdentity, MutationResponseStore, mutation_identity_from_headers


@dataclass(frozen=True)
class MutationReplay[ResponseT]:
    identity: MutationIdentity | None
    store: MutationResponseStore

    def existing(self) -> ResponseT | None:
        """Return the previously stored response for this identity, if any."""
        stored = self.store.get(self.identity)
        if stored is None:
            return None
        return stored  # type: ignore[return-value]

    def save(self, payload: Any) -> None:
        self.store.save(self.identity, payload)


def open_mutation_replay(
    store: MutationResponseStore,
    headers: Mapping[str, str] | None,
) -> MutationReplay[Any]:
    return MutationReplay(identity=mutation_identity_from_headers(headers), store=store)
