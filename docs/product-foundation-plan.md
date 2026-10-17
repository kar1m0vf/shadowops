# ShadowOps v0.2 implementation plan

Base: latest fetched `origin/feat/integration`, `adae3bb26f3bd00523fd8ed40f39981bbc738bc1`.
Working tree was clean; branch `feat/product-foundation` created without changing main.
No collaborators, deployments, data resets or historical evidence edits are planned.

## Audit and baseline (before implementation)

Reviewed integration/submission guides, compiler/provider and evidence validation,
recorder instrumentation/privacy configuration, replay models/policy/executor/manager,
API routes, frontend navigation/review/approval contracts and existing tests.

- Frontend: 19 tests passed; TypeScript, live and archive builds passed.
- ShadowBank production build passed.
- Backend first baseline: 149 passed, 3 failed, one existing Starlette warning.
  All failures were real-browser actionability timeouts at the existing 350 ms test
  timeout. They also failed independently and outside the sandbox. A separate
  unchanged-fixture Chromium measurement took 1.672 seconds for a normal click.
  Raise only the fixture actionability time budget to 3000 ms; retain all actual
  actionability checks, negative tests and assertions. Production remains 5000 ms.
- Replay currently marks cancellations/restarts failed, but lacks a central
  authorization/audit boundary and explicit unknown-result reconciliation.
- New chat must use the real provider, never the public deterministic sandbox.

## Implementation sequence

1. Add strict safety models, conservative deterministic classification, local
   permission scopes and independent approval evidence. Persist sanitized,
   append-oriented authorization and execution audit records in an additive table.
2. Integrate preflight and the existing BrowserExecutor/ReplayManager. Keep live
   privacy, locator and ShadowBank checks. Fence cancellation, preserve attempts,
   mark uncertain side effects and require explicit reconciliation before restart.
3. Add a bounded local-only structured AI chat interpreter. Validate every model
   intent and ground IDs/parameters in separately selected user context. Dispatch
   read-only services only; stop proposals go to the existing human control route.
   Do not persist conversations or treat generated explanations as execution proof.
4. Add Agent Chat, shared risk/status/evidence components and links to existing
   recording, skill and replay controls. Keep the public demo module untouched.
5. Add negative security, provider, replay and UI contract tests; run full
   regressions and real Chromium checks. Attempt a separate real Ollama smoke test
   only if installed model/service are available. Document verified results and
   limitations, then make meaningful feature-branch commits and push safely.

## Boundaries

Local single-operator policy is configuration, not authentication or RBAC. SQLite
audit is durable ordinary local storage, not tamper-proof. Browser writes still
need existing explicit approvals; chat cannot approve, start replay, change policy,
invent variable sources, execute generated code or certify business success.
No public services, new AI capabilities, public-demo edits or deployment.

## Completed validation

Final backend suite: 205 passed; frontend: 24 passed. Live/archive and ShadowBank
production builds and TypeScript checks passed. Real local Qwen inference,
19 real local/archive Chromium checks and 6 isolated real AI/UI stop checks
passed. The isolated stop used a copy of actual data and stopped at missing
parameters before browser launch. Historical evidence remains original.
