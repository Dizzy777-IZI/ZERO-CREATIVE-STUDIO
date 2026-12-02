import unittest

from zero_router.engines import (
    DisabledEngineAdapter,
    EngineRegistry,
    EngineUnavailableError,
)
from zero_router.jobs import JobManifest
from zero_router.policy import Engine, Operation


class EngineAdapterContractTests(unittest.TestCase):
    def setUp(self):
        self.manifest = JobManifest(
            job_id="contract-001",
            operation=Operation.IMAGE_UPSCALING,
        )

    def test_disabled_private_adapter_never_claims_support(self):
        adapter = DisabledEngineAdapter(Engine.PRIVATE_LOCAL)
        self.assertFalse(adapter.supports(self.manifest))

    def test_disabled_adapter_fails_closed_without_processing_media(self):
        adapter = DisabledEngineAdapter(Engine.PRIVATE_LOCAL)
        with self.assertRaisesRegex(EngineUnavailableError, "no media was processed"):
            adapter.execute(self.manifest)

    def test_none_cannot_be_instantiated_as_an_adapter(self):
        with self.assertRaisesRegex(ValueError, "routing decision"):
            DisabledEngineAdapter(Engine.NONE)

    def test_registry_does_not_invent_unregistered_adapters(self):
        registry = EngineRegistry()
        self.assertEqual(registry.available(), ())
        with self.assertRaisesRegex(EngineUnavailableError, "No adapter is registered"):
            registry.get(Engine.CLOUD)

    def test_registry_rejects_duplicate_engine_registration(self):
        adapter = DisabledEngineAdapter(Engine.PRIVATE_LOCAL)
        registry = EngineRegistry((adapter,))
        with self.assertRaisesRegex(ValueError, "already registered"):
            registry.register(DisabledEngineAdapter(Engine.PRIVATE_LOCAL))

    def test_registry_exposes_only_explicitly_registered_engines(self):
        registry = EngineRegistry((DisabledEngineAdapter(Engine.PRIVATE_LOCAL),))
        self.assertEqual(registry.available(), (Engine.PRIVATE_LOCAL,))
        self.assertIs(registry.get(Engine.PRIVATE_LOCAL), registry.get(Engine.PRIVATE_LOCAL))

    def test_registry_rejects_none_as_a_lookup_target(self):
        with self.assertRaisesRegex(EngineUnavailableError, "No inference engine"):
            EngineRegistry().get(Engine.NONE)


if __name__ == "__main__":
    unittest.main()
