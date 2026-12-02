# AI Workflows

This directory defines model and engine workflows used by ZERO.

## Current files

- `engine-routing.yaml` — privacy-first routing policy and deployment flags.
- `../src/zero_router/jobs.py` — versioned, validated provider-neutral job manifest.
- `../src/zero_router/policy.py` — deterministic privacy-first engine selection.
- `../src/zero_router/engines.py` — provider-neutral adapter protocol and explicit engine registry.
- `../docs/DUAL-ENGINE-ARCHITECTURE.md` — system architecture, network semantics, phases, and quality gates.

## Current implementation status

The job manifest, routing policy, and adapter contract are implemented and covered by tests. The YAML configuration is not yet wired into a running job service. The adapter registry is an allow-list only; no real model runtime, provider adapter, API endpoint, job queue, or worker is connected.

Both engine deployments remain disabled. The disabled adapter intentionally rejects execution and does not process or upload media.

## Key design decision

Private inference runs on an owner-controlled worker separate from the owner's PC. It can run without outbound internet during inference after provisioning. A controlled private network path is still needed to submit jobs and retrieve outputs.

Cloud processing is disabled by default. Do not upload user media to a hosted provider without explicit per-job consent.

## Safety invariants

- Private and sensitive jobs never silently fall back to cloud.
- Cloud routing requires public classification and explicit per-job consent.
- An unregistered or disabled engine fails closed.
- `Engine.NONE` is a routing result, never an executable adapter.
- Provider credentials and model weights must remain outside Git.
- Do not claim inference is available until a real adapter, runtime, deployment, and end-to-end test exist.

## Next engineering increment

Wire the validated configuration and routing decision into a job orchestration layer with explicit lifecycle states, bounded resource limits, cancellation, and audit-safe metadata. Keep real execution disabled until a separately approved worker is provisioned and tested.
