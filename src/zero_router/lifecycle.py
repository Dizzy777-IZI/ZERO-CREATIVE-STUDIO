"""Deterministic, in-memory job lifecycle primitives.

This module tracks state only. It does not enqueue work, start workers, retain
media, or execute inference.
"""

import re
from dataclasses import dataclass
from enum import Enum


class JobState(str, Enum):
    QUEUED = "queued"
    VALIDATED = "validated"
    ROUTED = "routed"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


_TERMINAL = frozenset({JobState.SUCCEEDED, JobState.FAILED, JobState.CANCELLED})
_TRANSITIONS = {
    JobState.QUEUED: frozenset({JobState.VALIDATED, JobState.FAILED, JobState.CANCELLED}),
    JobState.VALIDATED: frozenset({JobState.ROUTED, JobState.FAILED, JobState.CANCELLED}),
    JobState.ROUTED: frozenset({JobState.RUNNING, JobState.FAILED, JobState.CANCELLED}),
    JobState.RUNNING: frozenset({JobState.SUCCEEDED, JobState.FAILED, JobState.CANCELLED}),
    JobState.SUCCEEDED: frozenset(),
    JobState.FAILED: frozenset(),
    JobState.CANCELLED: frozenset(),
}
_JOB_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")


class InvalidJobTransition(ValueError):
    """Raised when a job attempts an illegal or post-terminal transition."""


@dataclass(frozen=True)
class JobLifecycle:
    """Immutable state snapshot; callers replace it after each valid transition."""

    job_id: str
    state: JobState = JobState.QUEUED

    def __post_init__(self) -> None:
        if not isinstance(self.job_id, str) or not _JOB_ID.fullmatch(self.job_id):
            raise ValueError("job_id must be a 1-128 character safe identifier.")
        if not isinstance(self.state, JobState):
            raise TypeError("state must be a JobState.")

    def transition(self, target: JobState) -> "JobLifecycle":
        if not isinstance(target, JobState):
            raise TypeError("target must be a JobState.")
        if target not in _TRANSITIONS[self.state]:
            raise InvalidJobTransition(
                f"Cannot transition job from {self.state.value} to {target.value}."
            )
        return JobLifecycle(job_id=self.job_id, state=target)

    @property
    def terminal(self) -> bool:
        return self.state in _TERMINAL

    def cancel(self) -> "JobLifecycle":
        if self.terminal:
            raise InvalidJobTransition(
                f"Cannot cancel a job in terminal state {self.state.value}."
            )
        return self.transition(JobState.CANCELLED)
