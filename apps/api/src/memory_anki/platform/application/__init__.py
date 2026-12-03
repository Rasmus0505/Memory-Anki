"""Cross-context runtime contracts and adapters."""

from .ai_runtime import (
    AiAllRelaysFailed,
    AiRuntimeProvider,
    ResolvedAiRuntime,
    record_call,
    relay_label,
    runtime_chain,
)
from .mutation_replay import MutationReplay, open_mutation_replay
from .mutations import (
    MUTATION_ID_HEADER,
    MutationIdentity,
    MutationResponseStore,
    mutation_identity_from_headers,
)
from .unit_of_work import UnitOfWork

__all__ = [
    "AiAllRelaysFailed",
    "AiRuntimeProvider",
    "record_call",
    "relay_label",
    "runtime_chain",
    "MUTATION_ID_HEADER",
    "MutationIdentity",
    "MutationReplay",
    "MutationResponseStore",
    "open_mutation_replay",
    "ResolvedAiRuntime",
    "UnitOfWork",
    "mutation_identity_from_headers",
]
