# AI Workflows

This directory defines model and engine workflows used by ZERO.

## Current files

- `engine-routing.yaml` — privacy-first routing policy and deployment flags.
- `../src/zero_router/jobs.py` — versioned, validated provider-neutral job manifest.
- `../src/zero_router/policy.py` — deterministic privacy-first engine selection.
- `../src/zero_router/adapters.py` — health-checked execution adapter boundary used by the current orchestration service.
- `../src/zero_router/service.py` — validates adapter readiness, routes each job, sanitizes provider failures, and validates output metadata before returning an artifact.
- `../src/zero_router/lifecycle.py` — immutable job lifecycle state model with guarded transitions and cancellation.
- `../src/zero_router/resources.py` — hard-ceiling resource policy and measured-usage validation primitives.
- `../src/zero_router/audit.py` — allow-listed operational audit events that exclude media references, prompts, and secrets.
- `../docs/DUAL-ENGINE-ARCHITECTURE.md` — system architecture, network semantics, phases, and quality gates.

## Current implementation status

The job manifest, routing policy, health-checked adapter boundary, inference orchestration service, and in-memory lifecycle state model are implemented and covered by tests. The service is the single adapter contract and fails closed if an adapter is missing, unhealthy, inconsistent, or returns malformed output metadata. Provider exceptions are replaced with a safe generic error. Lifecycle transitions are deterministic and terminal jobs cannot be resumed or cancelled again. The unused legacy `engines.py` registry scaffold has been removed to prevent a second, divergent adapter contract. Resource-limit checks require a future worker to supply measured usage; client estimates are not trusted and these primitives do not yet enforce limits in a live worker. Audit events are safe metadata objects, not yet persisted or emitted to a log sink. The YAML configuration is not yet wired into a running job service. No real model runtime, provider adapter, API endpoint, persistent job queue, cancellation signal to a worker, or worker is connected.

Both engine deployments remain disabled. The disabled adapter intentionally rejects execution and does not process or upload media.

## Key design decision

Private inference runs on an owner-controlled worker separate from the owner's PC. It can run without outbound internet during inference after provisioning. A controlled private network path is still needed to submit jobs and retrieve outputs.

Cloud processing is disabled by default. Do not upload user media to a hosted provider without explicit per-job consent.

## Safety invariants

- Private and sensitive jobs never silently fall back to cloud.
- Cloud routing requires public data classification and explicit per-job consent.
- An unregistered or disabled engine fails closed.
- `Engine.NONE` is a routing result, never an executable adapter.
- Lifecycle state is metadata only; it does not imply work is queued or running.
- Provider credentials and model weights must remain outside Git.
- Do not claim inference is available until a real adapter, runtime, deployment, and end-to-end test exist.

## Next engineering increment

Wire measured resource checks into the worker boundary and connect audit events to a privacy-reviewed sink. Keep real execution disabled until a separately approved worker is provisioned and tested.
