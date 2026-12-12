"""Allow-listed audit metadata; deliberately excludes user content and secrets."""

import re
from dataclasses import dataclass
from datetime import datetime, timezone

from .jobs import JobManifest
from .lifecycle import JobState
from .policy import Engine


_EVENT_TYPES = frozenset({
    "job_accepted", "job_validated", "job_routed", "job_started",
    "job_succeeded", "job_failed", "job_cancelled",
})
_CODE = re.compile(r"^[A-Z0-9_]{1,64}$")


@dataclass(frozen=True)
class AuditEvent:
    job_id: str
    event_type: str
    operation: str
    classification: str
    engine: str
    state: str
    outcome_code: str | None
    occurred_at: str

    @classmethod
    def create(
        cls,
        job: JobManifest,
        *,
        event_type: str,
        engine: Engine = Engine.NONE,
        state: JobState,
        outcome_code: str | None = None,
        occurred_at: datetime | None = None,
    ) -> "AuditEvent":
        if not isinstance(job, JobManifest):
            raise TypeError("job must be a validated JobManifest.")
        # Check the type before set membership so unhashable inputs (e.g. list)
        # are rejected predictably rather than leaking an implementation error.
        if not isinstance(event_type, str) or event_type not in _EVENT_TYPES:
            raise ValueError("Unsupported audit event type.")
        if not isinstance(engine, Engine) or not isinstance(state, JobState):
            raise TypeError("engine and state must use their declared enums.")
        if outcome_code is not None and (
            not isinstance(outcome_code, str) or not _CODE.fullmatch(outcome_code)
        ):
            raise ValueError("outcome_code must be a safe uppercase code.")
        timestamp = occurred_at or datetime.now(timezone.utc)
        if not isinstance(timestamp, datetime) or timestamp.tzinfo is None:
            raise ValueError("occurred_at must be timezone-aware.")
        return cls(
            job_id=job.job_id,
            event_type=event_type,
            operation=job.operation.value,
            classification=job.classification.value,
            engine=engine.value,
            state=state.value,
            outcome_code=outcome_code,
            occurred_at=timestamp.astimezone(timezone.utc).isoformat(),
        )

    def to_dict(self) -> dict[str, str | None]:
        return {
            "job_id": self.job_id,
            "event_type": self.event_type,
            "operation": self.operation,
            "classification": self.classification,
            "engine": self.engine,
            "state": self.state,
            "outcome_code": self.outcome_code,
            "occurred_at": self.occurred_at,
        }
