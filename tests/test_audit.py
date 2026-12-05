import unittest
from datetime import datetime, timezone

from zero_router.audit import AuditEvent
from zero_router.jobs import JobManifest
from zero_router.lifecycle import JobState
from zero_router.policy import Classification, Engine, Operation


class AuditEventTests(unittest.TestCase):
    def setUp(self):
        self.job = JobManifest(
            job_id="audit-job-001",
            operation=Operation.IMAGE_GENERATION,
            classification=Classification.PRIVATE,
            input_media=("private-asset-reference",),
        )

    def test_event_contains_only_allowlisted_operational_metadata(self):
        event = AuditEvent.create(
            self.job,
            event_type="job_failed",
            engine=Engine.NONE,
            state=JobState.FAILED,
            outcome_code="ENGINE_DISABLED",
            occurred_at=datetime(2026, 12, 3, tzinfo=timezone.utc),
        )
        record = event.to_dict()
        self.assertEqual(record["job_id"], "audit-job-001")
        self.assertEqual(record["outcome_code"], "ENGINE_DISABLED")
        self.assertNotIn("input_media", record)
        self.assertNotIn("prompt", record)
        self.assertNotIn("secret", record)

    def test_unknown_event_type_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            AuditEvent.create(self.job, event_type="upload_media", state=JobState.QUEUED)

    def test_unhashable_event_type_is_rejected_cleanly(self):
        for invalid in ([], {}, None, 123):
            with self.subTest(invalid=invalid):
                with self.assertRaisesRegex(ValueError, "Unsupported"):
                    AuditEvent.create(self.job, event_type=invalid, state=JobState.QUEUED)

    def test_unsafe_outcome_code_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "outcome_code"):
            AuditEvent.create(
                self.job, event_type="job_failed", state=JobState.FAILED,
                outcome_code="token=secret",
            )

    def test_naive_timestamp_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "timezone-aware"):
            AuditEvent.create(
                self.job, event_type="job_accepted", state=JobState.QUEUED,
                occurred_at=datetime(2026, 12, 3),
            )

    def test_unvalidated_job_is_rejected(self):
        with self.assertRaises(TypeError):
            AuditEvent.create({}, event_type="job_accepted", state=JobState.QUEUED)


if __name__ == "__main__":
    unittest.main()
