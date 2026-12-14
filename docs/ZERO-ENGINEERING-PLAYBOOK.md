# ZERO Engineering Playbook

Status: Proposed operating standard
Date: 2026-11-29
Repository: Dizzy777-IZI/ZERO-CREATIVE-STUDIO
Operating constraint: Rp0; no paid services, paid APIs, billing activation, or personal-PC AI model downloads.

## Mission

Make this repository the reusable engineering foundation for building excellent websites and applications. ZERO should accumulate verified patterns, components, templates, tests, security controls, deployment workflows, and decision records so future products can be assembled consistently rather than reinvented.

This playbook governs the way we research, design, implement, test, release, and maintain projects. It is not a promise that every technology or feature is already implemented.

## Non-negotiable rules

1. **Evidence before adoption.** Prefer official specifications, vendor documentation, standards bodies, security advisories, and reproducible engineering reports. Record publication/update dates and compatibility.
2. **No trend-driven rewrites.** Adopt a technology only when it solves a measured problem or materially improves maintainability, security, accessibility, performance, or delivery.
3. **Rp0 by default.** Reject paid APIs, paid hosting tiers, paid build minutes, paid GPU, subscriptions, billing activation, card entry, and usage-based services. Stop if a workflow can incur charges.
4. **No secrets in Git.** Never commit credentials, API keys, tokens, cookies, private user data, or production secrets. Use placeholders in examples and secret scanning where available.
5. **Preview before Production.** Changes are isolated in branches and reviewed through Pull Requests. Never auto-merge or auto-deploy a risky change directly to Production.
6. **Honest capability labels.** Distinguish implemented, beta, planned, disabled, and blocked capabilities. A green build is not proof of a working live product.
7. **Privacy by design.** Minimize collection, avoid unsolicited telemetry, and make data movement explicit. No silent media uploads or cloud fallback.
8. **Accessible by default.** Keyboard access, visible focus, semantic structure, contrast, reduced motion, and responsive layouts are baseline requirements.
9. **Small reversible changes.** Prefer focused commits, migration notes, rollback paths, and tests over large speculative refactors.
10. **No false verification.** Report exactly which tests ran, which passed, what was not tested, and whether a live endpoint was actually checked.

## Research operating system

### Source priority

- Tier 1: W3C, WHATWG, TC39, IETF, MDN, OWASP, browser vendors, framework/runtime maintainers, official cloud platform docs, official release notes and security advisories.
- Tier 2: peer-reviewed papers, engineering blogs with reproducible benchmarks, recognized accessibility/security organizations.
- Tier 3: community discussions and independent tutorials, used to discover problems and approaches, never as sole authority for security-critical decisions.

### Daily research record

For each useful finding, capture:
- date checked and source publication/update date;
- source title, publisher, and URL;
- what changed and why it matters;
- affected browsers, runtimes, versions, and compatibility constraints;
- security, privacy, accessibility, performance, and cost implications;
- evidence quality and uncertainty;
- recommendation: adopt, test, defer, or reject;
- repository location and related issue/PR, if implemented.

Do not create low-value daily noise. If no material change is found, record “no actionable update” rather than inventing work. Avoid copying article text; summarize in original language and cite the source.

### Research domains

1. Product discovery, information architecture, interaction design, design systems and usability.
2. HTML, CSS, JavaScript/TypeScript, browser APIs, rendering, networking and web standards.
3. Frontend frameworks, routing, state, forms, component architecture and build tooling.
4. Backend/API design, validation, authentication boundaries, rate limiting and data modeling.
5. Application security, supply-chain security, privacy, threat modeling and incident response.
6. Accessibility and inclusive design, including WCAG updates and assistive technology behavior.
7. Performance, caching, Core Web Vitals, profiling and resource budgets.
8. Testing strategy: unit, component, integration, E2E, visual regression and cross-browser.
9. Deployment, CI/CD, infrastructure-as-code, observability and rollback.
10. Media workflows: image decoding/rendering, video/audio codecs, encoding, containers and browser support.
11. AI engineering: model/provider boundaries, inference architecture, evaluation, safety and data governance.
12. Developer experience: repository templates, contribution rules, documentation and automation.

## Reusable repository architecture

Build shared foundations only when a real use case validates them. Keep modules independently testable and avoid premature monorepo complexity.

Suggested long-term organization:
- `apps/`: deployable products and demos;
- `packages/ui/`: accessible design-system primitives;
- `packages/config/`: shared lint, formatting, TypeScript and test configuration;
- `packages/domain/`: framework-independent domain types and validation;
- `packages/testing/`: reusable fixtures and test utilities;
- `docs/adr/`: architecture decision records;
- `docs/research/`: dated research notes and source register;
- `docs/security/`: threat models, security controls and response checklists;
- `templates/`: starter templates only after repeated patterns are proven;
- `scripts/`: deterministic maintenance and validation scripts.

Do not migrate the existing ZERO app into this layout until the React/TypeScript/Vite rebuild is proven in Preview. Avoid empty folders and speculative packages.

## Default technology evaluation rubric

Score candidates from 1–5 for:
- fit to product requirements;
- security and maintenance posture;
- accessibility support;
- performance and bundle/runtime cost;
- browser/platform compatibility;
- documentation and ecosystem maturity;
- testability and developer experience;
- free-tier sustainability and exit cost.

A candidate must not be selected solely because it is popular. Record rejected alternatives and the reason for rejection. Re-evaluate when requirements or platform constraints change.

## Design and implementation standard

- Start with user journeys and task completion, not decorative landing pages.
- Define page states: loading, empty, success, error, disabled, offline and permission denied.
- Use shared tokens and components; avoid one-off styling where a reusable primitive is justified.
- Keep domain logic out of presentation components.
- Define types and validation at trust boundaries.
- Make asynchronous work cancellable and clean up event listeners, workers, object URLs, streams and media resources.
- Respect reduced motion, keyboard operation and responsive reflow.
- Do not add remote fonts, analytics, trackers or third-party scripts by default.
- Keep dependencies minimal, pinned through a lockfile, and reviewed for maintenance and licensing.

## Security and privacy gates

Before release, verify:
- no secrets or private data in source, build output, logs or fixtures;
- input validation for files, URLs, metadata and user text;
- restrictive Content Security Policy and appropriate security headers;
- API routes and HTTP methods are explicitly allowlisted;
- safe handling of uploads, downloads, redirects and cross-origin requests;
- no unexpected outbound network requests;
- dependency and license review;
- clear consent and retention behavior for any data leaving the browser;
- no hidden cloud fallback and no sensitive data sent to external services.

For ZERO Creative Studio specifically: PRIVATE/SENSITIVE media never routes to cloud. PUBLIC media still requires explicit per-job consent. Cloud and private inference remain disabled until a real engine and cost/privacy review are approved. No AI models are to be downloaded to the user's personal PC.

## Quality gates and release process

### Pull Request checklist

- [ ] Problem and user impact stated.
- [ ] Scope is small and reversible.
- [ ] Relevant docs and architecture decisions updated.
- [ ] Typecheck, lint and automated tests pass where configured.
- [ ] New behavior has regression tests.
- [ ] Keyboard and responsive behavior reviewed.
- [ ] Security/privacy implications documented.
- [ ] No paid dependency or billing path introduced.
- [ ] Preview build and runtime checked where available.
- [ ] Rollback or mitigation path documented.
- [ ] Claims in UI and release notes match actual behavior.

### Required verification layers

1. Static checks: formatting, lint, typecheck, dependency and secret checks.
2. Unit/component tests: domain rules, component states and error paths.
3. Integration tests: complete user workflows and API boundaries.
4. Browser E2E: desktop and mobile viewports, keyboard and major supported browsers.
5. Security/privacy: CSP, route/method restrictions, outbound network and secret exposure.
6. Accessibility: automated checks plus manual keyboard/focus/contrast review.
7. Performance: measured build and runtime budgets, not assumed improvements.
8. Deployment: Preview build, route smoke tests, API smoke tests, then controlled Production promotion.
9. Post-release: monitor errors, document regressions and verify rollback readiness.

A CI pass proves only the checks included in that workflow. A successful Cloudflare build does not prove that the public URL or every feature works.

## ZERO Creative Studio execution roadmap

### Track A — Product foundation
1. Audit current routes, assets, scripts, tests and Cloudflare configuration.
2. Define information architecture, design tokens, shared shell and capability labels.
3. Build React + TypeScript + Vite application in an isolated branch.
4. Integrate static output with Workers Static Assets without breaking API routes.
5. Run Preview visual, responsive, accessibility, security and runtime QA.

### Track B — Creative workspaces
1. Projects/Home shell with honest empty and recent states.
2. Image Studio migration preserving currently working browser-local adjustments and safe export.
3. Maintain and validate the current browser-local multi-clip timeline: add/reorder/remove/replace/duplicate, trim/split, per-clip volume/speed/fades, sequential preview, and WebM export. Keep release claims gated by encoded-output and cross-browser evidence.
4. Prompt Studio as a local text workbench, clearly not a generator.
5. Local project persistence only after deletion, export, quota and privacy controls are tested.

### Track C — Advanced capabilities
1. Establish engine adapter contracts and capability detection.
2. Evaluate image/video processing options with representative fixtures and benchmarks.
3. Implement only deterministic, testable features that fit the free operating constraint.
4. Keep AI inference disabled until a genuinely available, tested, privacy-compliant engine exists.
5. Revisit private server infrastructure only after free, sustainable resources are verified; never assume an Always Free resource is guaranteed.

### Track D — Reusable website/app factory
After the ZERO app foundation is stable:
1. Extract only proven shared components and configuration.
2. Create a starter template with routing, design tokens, forms, validation, accessibility and tests.
3. Create reusable CI workflows and Preview/Production deployment templates.
4. Add security headers, dependency checks, secret scanning and release checklists.
5. Validate the starter by building a second small app; do not call it reusable until a second use case proves it.

## Decision records

Create an Architecture Decision Record (ADR) for choices that are expensive to reverse. Each ADR includes:
- context and constraints;
- decision and alternatives;
- evidence and sources;
- security/privacy/cost/accessibility implications;
- migration and rollback plan;
- date and review trigger.

## Metrics

Track only metrics that can be measured without invasive analytics:
- build/test reliability;
- defect and regression count;
- time to complete key user tasks in controlled tests;
- bundle size and measured performance;
- accessibility defects;
- dependency/security findings;
- Preview-to-Production release success;
- percentage of documented capabilities backed by tests.

Do not fabricate user engagement or business metrics. Do not add analytics beacons merely to populate dashboards.

## Immediate next actions

1. Finish PR #25 Browser QA, including native Safari startup diagnosis, without relaxing media-fade thresholds.
2. Resolve or obtain a documented security disposition for CodeQL alert #12; do not suppress an unresolved finding.
3. Keep PR #25 Draft and current editor pages available until Preview QA and the security review are complete.
4. Reconcile the PR base-branch snapshot before any merge consideration.
5. Add ADRs for frontend architecture, static asset deployment and privacy boundaries after the current implementation is verified.
6. Validate reusable UI primitives with a second small application before calling the foundation a general-purpose factory.

## Definition of done

ZERO becomes a reliable reusable foundation only when:
- the primary application has coherent navigation and consistent interaction patterns;
- reusable components have documented APIs and automated tests;
- a new small app can be created from the starter without copying ad hoc code;
- accessibility, security, performance and responsive behavior are verified;
- CI and Preview/Production workflows are repeatable;
- cost and privacy constraints are enforced;
- documentation describes the actual code, not aspirational features.
