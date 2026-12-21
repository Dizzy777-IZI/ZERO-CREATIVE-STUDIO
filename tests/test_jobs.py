import unittest

from zero_router.jobs import JobManifest
from zero_router.policy import Classification, Engine, Operation


class JobManifestTests(unittest.TestCase):
    def test_round_trip_preserves_private_defaults(self):
        manifest = JobManifest.from_dict({
            "schema_version": 1,
            "job_id": "job-001",
            "operation": "image_upscaling",
            "input_media": ["asset://source-1"],
        })
        self.assertEqual(manifest.classification, Classification.PRIVATE)
        self.assertFalse(manifest.cloud_consent)
        self.assertEqual(JobManifest.from_dict(manifest.to_dict()), manifest)

    def test_cloud_consent_must_be_boolean(self):
        with self.assertRaisesRegex(ValueError, "cloud_consent"):
            JobManifest.from_dict({
                "schema_version": 1, "job_id": "job-002",
                "operation": "image_generation", "cloud_consent": "yes",
            })

    def test_unknown_operation_is_rejected(self):
        with self.assertRaises(ValueError):
            JobManifest.from_dict({
                "schema_version": 1, "job_id": "job-003",
                "operation": "magic_edit",
            })

    def test_missing_job_id_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "job_id"):
            JobManifest.from_dict({"schema_version": 1, "operation": "color_adjustment"})

    def test_requested_engine_is_parsed(self):
        manifest = JobManifest.from_dict({
            "schema_version": 1, "job_id": "job-004",
            "operation": "color_adjustment", "requested_engine": "private_local",
        })
        self.assertEqual(manifest.requested_engine, Engine.PRIVATE_LOCAL)

    def test_boolean_is_not_accepted_as_schema_version(self):
        with self.assertRaisesRegex(ValueError, "schema_version"):
            JobManifest.from_dict({
                "schema_version": True, "job_id": "job-005",
                "operation": "color_adjustment",
            })

    def test_unknown_fields_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unknown job manifest field"):
            JobManifest.from_dict({
                "schema_version": 1, "job_id": "job-006",
                "operation": "color_adjustment", "execute_now": True,
            })

    def test_job_id_rejects_path_like_and_overlong_values(self):
        for job_id in ("../outside", "job with spaces", "x" * 129):
            with self.subTest(job_id=job_id), self.assertRaisesRegex(ValueError, "job_id"):
                JobManifest.from_dict({
                    "schema_version": 1, "job_id": job_id,
                    "operation": "color_adjustment",
                })

    def test_media_identifiers_are_bounded_unique_and_control_free(self):
        base = {"schema_version": 1, "job_id": "job-007", "operation": "image_upscaling"}
        for media in (["asset://one", "asset://one"], ["bad\nidentifier"], ["x" * 513], ["asset://"] * 17):
            with self.subTest(media=media), self.assertRaises(ValueError):
                JobManifest.from_dict({**base, "input_media": media})

    def test_output_format_is_validated(self):
        base = {"schema_version": 1, "job_id": "job-008", "operation": "image_upscaling"}
        self.assertEqual(JobManifest.from_dict({**base, "output_format": "image/webp"}).output_format, "image/webp")
        for output_format in ("../secret", "image/png\nX-Evil: yes", " "):
            with self.subTest(output_format=output_format), self.assertRaisesRegex(ValueError, "output_format"):
                JobManifest.from_dict({**base, "output_format": output_format})


if __name__ == "__main__":
    unittest.main()
