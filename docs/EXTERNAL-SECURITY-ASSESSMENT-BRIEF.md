# ZIRO Creative Studio — External Security Assessment Brief

Status: ready for an independent assessor; no external engagement has been confirmed.

## Objective

Obtain an independent, written security assessment of the ZIRO Creative Studio PR preview before enabling untrusted uploads, remote media processing, authentication, persistence, or production release.

## Authorized target and scope

- Repository: https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO
- PR: https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/25
- Preview origin: https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev
- In-scope paths: the five public HTML routes, read-only `/healthz` and `/api/*` routes, Worker response/security headers, browser-local image/video processing, and static asset delivery.
- Test only the preview origin above. Production and unrelated Cloudflare account resources are out of scope.
- Current application has no user account system, no remote media upload, and no enabled AI inference endpoint. Do not assume these features exist.

## Requested assessment

1. Threat model and attack-surface review.
2. Manual testing for reflected/stored/DOM XSS, CSP bypass, HTML injection, path traversal, HTTP method confusion, cache/header issues, MIME sniffing, clickjacking, CORS, and Worker routing edge cases.
3. Fuzzing of read-only API paths, query parameters, malformed requests, and media metadata parsing using non-sensitive synthetic fixtures.
4. Browser-local media handling review: malicious/corrupt image and video files, resource exhaustion controls, object URL lifecycle, and export failure recovery.
5. Dependency/supply-chain review and secret exposure review.
6. Reproducible findings with severity, affected URL/file/commit, minimal proof, impact, remediation, and retest result.

## Safety constraints

- No denial-of-service, load/stress flood, destructive payloads, persistence, social engineering, credential attacks, or tests against third-party systems.
- Do not access, copy, or exfiltrate data belonging to anyone else.
- Use synthetic fixtures only. Stop immediately if unexpected data exposure or service instability occurs.
- No production deployment, PR merge, or upload feature activation is authorized by this brief.
- Agree on written scope, timing, handling of evidence, and disclosure channel before active testing begins.

## Deliverables

- Signed or attributable assessment report identifying assessor and date.
- Scope/methodology and limitations.
- Findings ranked by severity with reproducible evidence.
- Remediation recommendations and retest confirmation.
- Explicit statement of what was not tested.

## Current controls and known limits

- Strict CSP; no `unsafe-inline`.
- Worker API is read-only and rejects unsupported methods.
- Uploads and remote inference remain disabled.
- CI includes CodeQL, dependency audits, ClamAV repository scanning, Playwright browser QA, and a passive OWASP ZAP baseline scan.
- Automated scanning is not a substitute for independent manual penetration testing.

## Initial outreach privacy boundary

The initial inquiry may include this brief's objective, requested skills, safety constraints, deliverables, and the fact that a private PR preview exists. Do not include the preview origin, credentials, private source archives, user data, or Cloudflare account details in the first contact. Share the preview origin only after the assessor's identity and suitability are verified and a written scope/confidentiality arrangement is agreed.
