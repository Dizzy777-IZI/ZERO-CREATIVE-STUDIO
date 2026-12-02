"""Safe inference adapter boundary.

The default adapter is deliberately disabled: it never loads a model, reads
media bytes, makes network requests, or pretends to generate an artifact.
"""

from dataclasses import dataclass
from typing import Any, Protocol

from .jobs import JobManifest
from .policy import Engine, Operation


@dataclass(frozen=True)
class AdapterHealth:
    engine: Engine
    ready: bool
    supported_operations: tuple[Operation, ...]
    reason: str


@dataclass(frozen=True)
class InferenceArtifact:
    """Metadata for a future generated artifact; contains no media bytes."""

    asset_id: str
    media_type: str
    mime_type: str


class InferenceUnavailableError(RuntimeError):
    """Raised when inference is requested from a disabled adapter."""

    code = "ENGINE_DISABLED"


class InferenceAdapter(Protocol):
    def capabilities(self) -> tuple[Operation, ...]: ...

    def health(self) -> AdapterHealth: ...

    def execute(self, job: JobManifest) -> InferenceArtifact: ...


class DisabledInferenceAdapter:
    """Fail-closed adapter used until an approved model runtime is provisioned."""

    def capabilities(self) -> tuple[Operation, ...]:
        return ()

    def health(self) -> AdapterHealth:
        return AdapterHealth(
            engine=Engine.NONE,
            ready=False,
            supported_operations=(),
            reason="AI inference is disabled; no model runtime is provisioned.",
        )

    def execute(self, job: JobManifest) -> InferenceArtifact:
        if not isinstance(job, JobManifest):
            raise TypeError("job must be a validated JobManifest.")
        raise InferenceUnavailableError(
            "ENGINE_DISABLED: ZERO has no enabled inference runtime."
        )
