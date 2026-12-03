import unittest

from zero_router.adapters import AdapterHealth, InferenceArtifact, InferenceUnavailableError
from zero_router.jobs import JobManifest
from zero_router.policy import Classification, Engine, Operation
from zero_router.service import (\n    InferenceArtifactValidationError, InferenceExecutionError,\n    InferenceRoutingError, InferenceService,\n)


class ReadyFakeAdapter:
    def __init__(self, engine, operations):
        self.engine = engine
        self.operations = tuple(operations)

    def capabilities(self):
        return self.operations

    def health(self):
        return AdapterHealth(self.engine, True, self.operations, "test adapter ready")

    def execute(self, job):
        return InferenceArtifact("generated-test-asset", "image", "image/png")


class MismatchedHealthAdapter(ReadyFakeAdapter):
    def health(self):
        return AdapterHealth(self.engine, False, self.operations, "not ready")


class BrokenHealthAdapter(ReadyFakeAdapter):
    def health(self):
        raise RuntimeError("simulated adapter health failure")


class BrokenExecutionAdapter(ReadyFakeAdapter):
    def execute(self, job):
        raise RuntimeError("provider-secret-token and internal endpoint")


class InvalidArtifactAdapter(ReadyFakeAdapter):
    def execute(self, job):
        return InferenceArtifact("../outside", "image", "image/png")


class InferenceServiceTests(unittest.TestCase):
    def setUp(self):
        self.private_job = JobManifest(
            job_id="private-image-job",
            operation=Operation.IMAGE_UPSCALING,
            classification=Classification.PRIVATE,
        )

    def test_no_registered_runtime_fails_closed(self):
        service = InferenceService()
        plan = service.plan(self.private_job)
        self.assertFalse(plan.decision.allowed)
        self.assertEqual(plan.decision.engine, Engine.NONE)
        with self.assertRaises(InferenceRoutingError):
            service.execute(self.private_job)

    def test_ready_private_adapter_executes_supported_job(self):
        adapter = ReadyFakeAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        plan = service.plan(self.private_job)
        self.assertTrue(plan.decision.allowed)
        self.assertEqual(plan.decision.engine, Engine.PRIVATE_LOCAL)
        self.assertEqual(service.execute(self.private_job).mime_type, "image/png")

    def test_private_media_never_falls_back_to_cloud(self):
        cloud = ReadyFakeAdapter(Engine.CLOUD, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.CLOUD: cloud})
        plan = service.plan(self.private_job)
        self.assertFalse(plan.decision.allowed)
        self.assertEqual(plan.decision.engine, Engine.NONE)

    def test_cloud_execution_requires_public_classification_and_consent(self):
        cloud = ReadyFakeAdapter(Engine.CLOUD, [Operation.IMAGE_GENERATION])
        service = InferenceService({Engine.CLOUD: cloud})
        job = JobManifest(
            job_id="public-cloud-job",
            operation=Operation.IMAGE_GENERATION,
            classification=Classification.PUBLIC,
            cloud_consent=True,
            requested_engine=Engine.CLOUD,
        )
        self.assertTrue(service.plan(job).decision.allowed)
        self.assertEqual(service.execute(job).asset_id, "generated-test-asset")

    def test_unready_adapter_is_not_treated_as_available(self):
        adapter = MismatchedHealthAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        self.assertFalse(service.plan(self.private_job).decision.allowed)

    def test_adapter_health_exception_fails_closed(self):
        adapter = BrokenHealthAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        self.assertFalse(service.plan(self.private_job).decision.allowed)

    def test_provider_exception_is_sanitized(self):
        adapter = BrokenExecutionAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        with self.assertRaises(InferenceExecutionError) as raised:
            service.execute(self.private_job)
        self.assertNotIn("provider-secret-token", str(raised.exception))
        self.assertEqual(raised.exception.code, "INFERENCE_EXECUTION_FAILED")

    def test_invalid_artifact_metadata_is_rejected(self):
        adapter = InvalidArtifactAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        with self.assertRaises(InferenceArtifactValidationError):
            service.execute(self.private_job)

    def test_artifact_media_type_must_match_mime_type(self):
        class MismatchedMediaAdapter(ReadyFakeAdapter):
            def execute(self, job):
                return InferenceArtifact("asset-123", "video", "image/png")
        adapter = MismatchedMediaAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        with self.assertRaises(InferenceArtifactValidationError):
            service.execute(self.private_job)

    def test_non_artifact_adapter_result_is_rejected(self):
        class WrongResultAdapter(ReadyFakeAdapter):
            def execute(self, job):
                return {"url": "https://untrusted.example/output.png"}
        adapter = WrongResultAdapter(Engine.PRIVATE_LOCAL, [Operation.IMAGE_UPSCALING])
        service = InferenceService({Engine.PRIVATE_LOCAL: adapter})
        with self.assertRaises(InferenceArtifactValidationError):
            service.execute(self.private_job)

    def test_engine_none_cannot_be_registered(self):
        with self.assertRaisesRegex(ValueError, "Engine.NONE"):
            InferenceService({Engine.NONE: object()})

    def test_execute_requires_validated_manifest(self):
        with self.assertRaisesRegex(TypeError, "JobManifest"):
            InferenceService().execute({"job_id": "invalid"})


if __name__ == "__main__":
    unittest.main()
