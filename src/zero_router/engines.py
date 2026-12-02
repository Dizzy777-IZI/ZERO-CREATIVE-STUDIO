"""Provider-neutral inference adapter contracts.

No adapter in this module performs inference or transfers media. Concrete
providers must be implemented and enabled in a separately reviewed change.
"""

from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from .jobs import JobManifest
from .policy import Engine


class EngineUnavailableError(RuntimeError):
    """Raised when an engine is not configured for execution."""


class InferenceExecutionError(RuntimeError):
    """A provider-neutral, user-safe inference failure."""


@dataclass(frozen=True)
class EngineResult:
    """Metadata for an output already produced by a trusted adapter.

    output_refs are opaque identifiers, never filesystem paths or URLs.
    Provider secrets and raw media bytes must not be placed here.
    """

    engine: Engine
    model_id: str
    model_version: str
    output_refs: tuple[str, ...]
    metadata: tuple[tuple[str, str], ...] = ()


@runtime_checkable
class EngineAdapter(Protocol):
    """Minimal interface every future inference provider must implement."""

    @property
    def engine(self) -> Engine: ...

    def supports(self, manifest: JobManifest) -> bool: ...

    def execute(self, manifest: JobManifest) -> EngineResult:
        """Execute an already-approved job; implementations must enforce limits."""
        ...


class DisabledEngineAdapter:
    """Fail-closed placeholder used while no inference runtime is deployed."""

    def __init__(self, engine: Engine) -> None:
        if engine is Engine.NONE:
            raise ValueError("Engine.NONE is a routing decision, not an adapter.")
        self._engine = engine

    @property
    def engine(self) -> Engine:
        return self._engine

    def supports(self, manifest: JobManifest) -> bool:
        return False

    def execute(self, manifest: JobManifest) -> EngineResult:
        raise EngineUnavailableError(
            f"{self._engine.value} inference is disabled; no media was processed."
        )


class EngineRegistry:
    """Explicit allow-list of adapters; it never discovers or auto-enables providers."""

    def __init__(self, adapters: tuple[EngineAdapter, ...] = ()) -> None:
        self._adapters: dict[Engine, EngineAdapter] = {}
        for adapter in adapters:
            self.register(adapter)

    def register(self, adapter: EngineAdapter) -> None:
        if adapter.engine is Engine.NONE:
            raise ValueError("Engine.NONE cannot be registered.")
        if adapter.engine in self._adapters:
            raise ValueError(f"An adapter for {adapter.engine.value} is already registered.")
        self._adapters[adapter.engine] = adapter

    def get(self, engine: Engine) -> EngineAdapter:
        if engine is Engine.NONE:
            raise EngineUnavailableError("No inference engine was selected.")
        try:
            return self._adapters[engine]
        except KeyError as exc:
            raise EngineUnavailableError(
                f"No adapter is registered for {engine.value}."
            ) from exc

    def available(self) -> tuple[Engine, ...]:
        return tuple(self._adapters)
