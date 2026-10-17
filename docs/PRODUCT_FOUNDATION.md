# ShadowOps v0.2 — Product Foundation

Branch: `feat/product-foundation`, based on fetched integration commit
`adae3bb26f3bd00523fd8ed40f39981bbc738bc1`. One developer, no deployment,
no main changes and no historical evidence edits.

## What works

- Local Agent Chat calls the configured real Ollama/OpenAI-compatible provider,
  validates its typed intent and dispatches bounded read-only backend services.
- Explicit context connects actual recordings, confirmed skills, parameters,
  replay progress, original execution evidence and approval controls.
- A deterministic Safety Kernel wraps the existing replay executor. It preserves
  privacy/allowlists, local origins, locator uniqueness, click approvals,
  attestation checks and final human verification.
- New append-oriented local audit events record independent decisions and actual
  outcomes without prompts, field values or secrets.
- Stop fences new actions, never automatically retries uncertain writes, and
  exposes stopped/unknown/reconciliation states. A separate human control path
  reconciles unknown results before another replay can start.
- The public archive and Guided Replay remain separate and do not call the local
  AI/backend. No Vercel deployment or repository visibility change was performed.

## Architecture

Agent Chat → strict `ModelIntent` → read-only service dispatcher → actual SQLite
facts. Stop proposals lead to the existing independently guarded replay controls.

Confirmed skill + explicit parameters/approvals → existing replay preflight →
Safety Kernel → existing BrowserExecutor privacy/locator/verifier checks →
Playwright → actual attempt results + persistent local audit → human outcome
verification. There is one ReplayManager, not a second agent execution engine.

The AI interprets requests; it does not invent or authoritatively summarize
execution facts. Responses explicitly distinguish model interpretation from
server-grounded evidence. Free-form generative explanations over private records
are intentionally deferred rather than allowed to claim unobserved success.

## Storage compatibility

Startup adds `safety_audit` and its execution-order index with `IF NOT EXISTS`.
Original events, drafts, confirmed skills, replay rows and screenshot files are
not rewritten by migration. New replay JSON fields are additive: canonical
`skill_version`, `stop_requested`, `result_state`, `reconciliation_required`,
`reconciled_at`, `browser_started`. Older completed payloads are read as known
results; missing browser-start evidence remains unknown. Existing API clients
and archived records remain compatible.

Recovery only updates previously pending/running/paused records to failed and
unknown; it never executes their actions again. Reconciliation is explicit and
does not change a failed replay into a completed one.

## Validation

Baseline before implementation: 19 frontend tests, TypeScript, live/archive
builds and ShadowBank build passed. Backend baseline was 149 passed / 3 failed;
the three existing 350 ms Chromium actionability tests also failed independently.
A measured unchanged-fixture click took 1.672 s. Only fixture timeout budgets
were raised to 3000 ms; assertions, real browser checks and negative cases remain.
Production action timeout remains 5000 ms.

Verified during implementation:

- Full backend regression: **205 passed**, one existing Starlette warning.
- Frontend: **24 passed**, TypeScript and live/archive production builds passed.
- Real configured `qwen3-vl:4b` inference selected `explain_skill` and retrieved
  the actual confirmed nine-step workflow. No browser actions executed.
- Real Chromium: **19 checks** for local model chat, stored workflow/status,
  navigation, original logs, desktop/mobile and archive separation.
- Isolated real Qwen → stop proposal → independent UI stop: **6 checks**. The
  actual manager cancelled a parameter-paused replay in a temporary DB copy.
  No bank workflow/browser steps were launched; no false success was reported.
- Existing API tests exercise actual Chromium fill, approvals, verification and
  final outcome against isolated generic fixtures. Mocks only exercise provider
  failure/protocol/security cases and are not evidence of real AI inference.

The final full regression run passed after the production audit guard and
browser-start evidence additions. Preservation digests confirmed the original
34 events, one draft, one confirmed skill and one replay were byte-identical at
the row level. Only the new audit table gained rows. Git verified no changes to
`web/public/demo/`, `web/src/demo/` or `sandbox/`.

## Exact source inventory

- `backend/safety/`: `__init__.py`, `models.py`, `risk_engine.py`, `policy.py`,
  `permissions.py`, `approvals.py`, `audit.py`, `privacy.py`, `routes.py`.
- `backend/chat/`: `__init__.py`, `models.py`, `service.py`, `routes.py`.
- Existing backend integration: `backend/main.py`, `backend/compiler/provider.py`,
  `backend/replay/browser.py`, `backend/replay/models.py`,
  `backend/replay/policy.py`, `backend/replay/routes.py`,
  `backend/replay/runner.py`.
- Backend tests/tools: `backend/tests/test_chat.py`,
  `backend/tests/test_safety.py`, `backend/tests/test_replay.py`,
  `backend/tools/smoke_local_chat.py`, `backend/tools/smoke_chat_stop_ui.py`.
- Frontend: `web/src/App.tsx`, `web/src/pages/AgentChat.tsx`,
  `web/src/pages/Replay.tsx`, `web/src/components/Safety.tsx`,
  `web/src/api/chat.ts`, `web/src/api/chat.test.ts`,
  `web/src/api/contracts.ts`, `web/src/styles.css`,
  `web/scripts/verify_product_foundation.py`.
- Documentation: `README.md`, `docs/product-foundation-plan.md`,
  `docs/PRODUCT_FOUNDATION.md`, `docs/SAFETY_ARCHITECTURE.md`,
  `docs/LOCAL_AI_CHAT.md`.

## Exact regression commands

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo\backend'
$env:PLAYWRIGHT_BROWSERS_PATH = '0'
.\.venv\Scripts\python.exe -m pytest -q
Set-Location '..\web'
npm run typecheck
npm test
npm run build
npm run build:demo
Set-Location '..\sandbox'
npm run build
```

Expect pytest and Node test summaries with zero failures, and Vite `built in`.
Known non-fatal warnings: Starlette TestClient deprecation and Zod annotations.
No extra product dependencies were introduced.

For live startup, configuration, chat, audit APIs and separate opt-in real-model
tests, use [Local AI Chat](LOCAL_AI_CHAT.md). For all security guarantees and
their limitations, use [Safety Architecture](SAFETY_ARCHITECTURE.md).

Read-only real UI plus public-build separation smoke, after `npm run build:demo`
and with backend/Control Center running (use an additional terminal for 5180):

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo'
.\backend\.venv\Scripts\python.exe -m http.server 5180 --bind 127.0.0.1 --directory web/dist
# In another terminal:
$env:PLAYWRIGHT_BROWSERS_PATH = '0'
.\backend\.venv\Scripts\python.exe web/scripts/verify_product_foundation.py --allow-real-inference
```

It needs actual existing recordings/skill/replay data and a ready local model;
it does not fake missing data or create a new dispute. Screenshots/results go to
TEMP. Desktop 1440×1000 and mobile 390×844 are checked using installed Chromium;
Browser plugin was unavailable. Public assets/evidence are tested locally only;
the production website is not redeployed or changed.

## Deferred work and limits

- No authenticated identities, enterprise RBAC, multi-tenant service, signed
  approvals, hardened OS sandbox or tamper-proof/encrypted audit claim.
- Local single-operator process only; no multi-worker execution coordinator.
- No autonomous chat execution, new skill compilation from chat, policy editing,
  arbitrary web/file/shell tools or Windows desktop agent.
- Critical-target matching is conservative and incomplete across arbitrary
  sites. R3 approval and existing local synthetic restrictions remain mandatory.
- No brand-new dispute was created for v0.2. DSP-1002 remains historical verified
  evidence. Real UI cancellation was tested before browser launch; real browser
  execution/approval behavior is covered separately by the existing fixture suite.
- No free-form generated account of business success. The initial chat is a
  real model intent router with authoritative backend evidence cards.
- Conversations are in-memory and not model memory; catalogs show latest 50,
  audits are paginated. Third-party model providers have separate retention rules.
- SQLite and browser effects cannot be committed atomically. A dispatched action
  can finish after stop; explicit reconciliation is required for uncertainty.

## Recommended next milestone

Add authenticated, scoped approval grants bound to execution/skill version/target
and an operation idempotency/reconciliation protocol with one real application.
Then harden the worker/process boundary and expand verified workflow coverage.
Keep AI intent parsing outside the authorization boundary throughout.
