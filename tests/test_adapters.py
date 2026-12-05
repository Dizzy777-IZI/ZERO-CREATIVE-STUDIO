import unittest

from zero_router.adapters import (
    DisabledInferenceAdapter,
    InferenceUnavailableError,
)
from zero_router.jobs import JobManifest
from zero_router.policy import Engine, Operation


class DisabledInferenceAdapterTests(unittest.TestCase):
    def setUp(self):
        self.adapter = DisabledInferenceAdapter()
        self.job = JobManifest(
            job_id="inference-test-001",
            operation=Operation.IMAGE_GENERATION,
        )

    def test_reports_no_capabilities_and_not_ready(self):
        self.assertEqual(self.adapter.capabilities(), ())
        health = self.adapter.health()
        self.assertEqual(health.engine, Engine.NONE)
        self.assertFalse(health.ready)
        self.assertEqual(health.supported_operations, ())

    def test_execution_fails_closed_with_stable_error_code(self):
        with self.assertRaises(InferenceUnavailableError) as raised:
            self.adapter.execute(self.job)
        self.assertEqual(raised.exception.code, "ENGINE_DISABLED")

    def test_execution_requires_validated_manifest(self):
        with self.assertRaisesRegex(TypeError, "JobManifest"):
            self.adapter.execute({"job_id": "not-validated"})


if __name__ == "__main__":
    unittest.main()
