"""Policy-enforced inference orchestration with no implicit runtime."""

from dataclasses import dataclass
from typing import Mapping

from .adapters import InferenceAdapter, InferenceArtifact, InferenceUnavailableError
from .jobs import JobManifest
from .policy import Engine, EngineCapabilities, Operation, RouteDecision, choose_engine


@dataclass(frozen=True)
class InferencePlan:
    job_id: str
    decision: RouteDecision


class InferenceRoutingError(RuntimeError):
    """Raised when policy cannot safely select an available inference adapter."""

    code = "INFERENCE_ROUTE_DENIED"


class InferenceService:
    """Coordinates validated jobs, privacy policy, and explicitly registered adapters.

    An adapter is considered available only when its own health check is ready.
    Configured engine preferences alone never make a runtime executable.
    """

    def __init__(self, adapters: Mapping[Engine, InferenceAdapter] | None = None):
        self._adapters = dict(adapters or {})
        if Engine.NONE in self._adapters:
            raise ValueError("Engine.NONE cannot be registered as an inference adapter.")

    def _capabilities(self, engine: Engine) -> EngineCapabilities:
        adapter = self._adapters.get(engine)
        if adapter is None:
            return EngineCapabilities(False, frozenset())
        try:
            health = adapter.health()
            if health.engine is not engine or not health.ready:
                return EngineCapabilities(False, frozenset())
            declared = frozenset(adapter.capabilities())
            # Health and adapter declarations must agree; fail closed on mismatch.
            if declared != frozenset(health.supported_operations):
                return EngineCapabilities(False, frozenset())
            if any(not isinstance(operation, Operation) for operation in declared):
                return EngineCapabilities(False, frozenset())
            return EngineCapabilities(True, declared)
        except Exception:
            # A broken or unavailable adapter must never become routable.
            return EngineCapabilities(False, frozenset())

    def plan(self, job: JobManifest) -> InferencePlan:
        if not isinstance(job, JobManifest):
            raise TypeError("job must be a validated JobManifest.")
        decision = choose_engine(
            job.to_policy_request(),
            self._capabilities(Engine.PRIVATE_LOCAL),
            self._capabilities(Engine.CLOUD),
        )
        return InferencePlan(job_id=job.job_id, decision=decision)

    def execute(self, job: JobManifest) -> InferenceArtifact:
        plan = self.plan(job)
        if not plan.decision.allowed:
            raise InferenceRoutingError(plan.decision.reason)
        adapter = self._adapters.get(plan.decision.engine)
        if adapter is None:
            raise InferenceRoutingError("Selected inference adapter is not registered.")
        # The adapter remains responsible for actual execution and artifact validation.
        return adapter.execute(job)
