"""Policy-enforced inference orchestration with no implicit runtime."""

import re
from dataclasses import dataclass
from typing import Mapping

from .adapters import InferenceAdapter, InferenceArtifact
from .jobs import JobManifest
from .policy import Engine, EngineCapabilities, Operation, RouteDecision, choose_engine


_ASSET_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_MIME_TYPE = re.compile(r"^[a-z0-9][a-z0-9.+-]{0,63}/[a-z0-9][a-z0-9.+-]{0,63}$")
_MEDIA_TYPES = frozenset({"image", "video", "audio", "file"})


@dataclass(frozen=True)
class InferencePlan:
    job_id: str
    decision: RouteDecision


class InferenceRoutingError(RuntimeError):
    """Raised when policy cannot safely select an available inference adapter."""

    code = "INFERENCE_ROUTE_DENIED"


class InferenceExecutionError(RuntimeError):
    """Safe, provider-neutral error that does not expose provider internals."""

    code = "INFERENCE_EXECUTION_FAILED"


class InferenceArtifactValidationError(InferenceExecutionError):
    """Raised when an adapter returns malformed or unsafe artifact metadata."""

    code = "INVALID_INFERENCE_ARTIFACT"


class InferenceService:
    """Coordinates validated jobs, privacy policy, adapters, and output checks.

    An adapter is considered available only when its health check is ready.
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

    @staticmethod
    def _validate_artifact(artifact: object) -> InferenceArtifact:
        if not isinstance(artifact, InferenceArtifact):
            raise InferenceArtifactValidationError(
                "Adapter returned an unsupported artifact result."
            )
        if (
            not isinstance(artifact.asset_id, str)
            or not _ASSET_ID.fullmatch(artifact.asset_id)
            or not isinstance(artifact.media_type, str)
            or artifact.media_type not in _MEDIA_TYPES
            or not isinstance(artifact.mime_type, str)
            or not _MIME_TYPE.fullmatch(artifact.mime_type)
            or artifact.mime_type.split("/", 1)[0] != artifact.media_type
            and artifact.media_type != "file"
        ):
            raise InferenceArtifactValidationError(
                "Adapter returned invalid artifact metadata."
            )
        return artifact

    def execute(self, job: JobManifest) -> InferenceArtifact:
        plan = self.plan(job)
        if not plan.decision.allowed:
            raise InferenceRoutingError(plan.decision.reason)
        adapter = self._adapters.get(plan.decision.engine)
        if adapter is None:
            raise InferenceRoutingError("Selected inference adapter is not registered.")
        try:
            artifact = adapter.execute(job)
        except Exception:
            # Do not surface provider URLs, credentials, stack traces, or raw errors.
            raise InferenceExecutionError(
                "Inference execution failed; provider details were withheld."
            ) from None
        return self._validate_artifact(artifact)
