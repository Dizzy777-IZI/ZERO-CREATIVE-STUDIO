import unittest

from zero_router.lifecycle import (
    InvalidJobTransition,
    JobLifecycle,
    JobState,
)


class JobLifecycleTests(unittest.TestCase):
    def test_happy_path_reaches_success(self):
        job = JobLifecycle("job-001")
        for state in (
            JobState.VALIDATED,
            JobState.ROUTED,
            JobState.RUNNING,
            JobState.SUCCEEDED,
        ):
            job = job.transition(state)
        self.assertTrue(job.terminal)
        self.assertEqual(job.state, JobState.SUCCEEDED)

    def test_cancellation_is_allowed_before_terminal_state(self):
        job = JobLifecycle("job-002").transition(JobState.VALIDATED)
        cancelled = job.cancel()
        self.assertEqual(cancelled.state, JobState.CANCELLED)
        self.assertTrue(cancelled.terminal)
        self.assertEqual(job.state, JobState.VALIDATED)

    def test_cannot_skip_required_lifecycle_stages(self):
        with self.assertRaises(InvalidJobTransition):
            JobLifecycle("job-003").transition(JobState.RUNNING)

    def test_cannot_resume_or_cancel_terminal_job(self):
        completed = JobLifecycle("job-004").transition(JobState.CANCELLED)
        with self.assertRaises(InvalidJobTransition):
            completed.transition(JobState.QUEUED)
        with self.assertRaises(InvalidJobTransition):
            completed.cancel()

    def test_failure_can_end_each_nonterminal_stage(self):
        for initial in (
            JobState.QUEUED,
            JobState.VALIDATED,
            JobState.ROUTED,
            JobState.RUNNING,
        ):
            job = JobLifecycle("job-005", initial).transition(JobState.FAILED)
            self.assertTrue(job.terminal)

    def test_transition_requires_enum_value(self):
        with self.assertRaises(TypeError):
            JobLifecycle("job-006").transition("validated")

    def test_initial_snapshot_validates_identifier_and_state(self):
        with self.assertRaises(ValueError):
            JobLifecycle("../unsafe")
        with self.assertRaises(TypeError):
            JobLifecycle("job-007", "running")


if __name__ == "__main__":
    unittest.main()
