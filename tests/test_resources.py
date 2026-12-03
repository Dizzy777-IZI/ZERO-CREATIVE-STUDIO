import unittest

from zero_router.resources import ResourceLimitExceeded, ResourceLimits, ResourceUsage


class ResourceLimitTests(unittest.TestCase):
    def test_default_limits_accept_usage_within_bounds(self):
        ResourceUsage(input_bytes=1024, pixels=2_000_000).validate_against(ResourceLimits())

    def test_usage_over_any_limit_is_rejected(self):
        with self.assertRaises(ResourceLimitExceeded) as raised:
            ResourceUsage(input_bytes=513 * 1024 * 1024, pixels=100_000_001).validate_against(ResourceLimits())
        self.assertEqual(raised.exception.code, "RESOURCE_LIMIT_EXCEEDED")
        self.assertIn("input_bytes", str(raised.exception))
        self.assertIn("pixels", str(raised.exception))

    def test_limits_cannot_be_raised_above_hard_ceiling(self):
        with self.assertRaisesRegex(ValueError, "max_pixels"):
            ResourceLimits(max_pixels=100_000_001)

    def test_boolean_is_not_accepted_as_numeric_limit_or_usage(self):
        with self.assertRaisesRegex(ValueError, "max_input_bytes"):
            ResourceLimits(max_input_bytes=True)
        with self.assertRaisesRegex(ValueError, "input_bytes"):
            ResourceUsage(input_bytes=True)

    def test_negative_usage_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "non-negative"):
            ResourceUsage(output_bytes=-1)

    def test_wrong_limits_type_is_rejected(self):
        with self.assertRaises(TypeError):
            ResourceUsage().validate_against(object())


if __name__ == "__main__":
    unittest.main()
