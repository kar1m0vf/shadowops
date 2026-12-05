# ShadowOps v0.2 Safety Architecture

This is a local, single-operator foundation. It is not enterprise authentication,
RBAC, a hardened sandbox, or a tamper-proof audit product.

## Trust boundary

`chat.ModelIntent` accepts exactly one enum field: `intent`. Model output cannot
contain IDs, tool arguments, approvals, risk, policy, code or execution claims.
Unknown/extra fields, invalid JSON, oversized output and provider failures are
rejected. The user selects actual stored context separately. The model never
receives full recordings, skill contents, secrets, screenshots or audit trails.
Retrieved text remains task data and is rendered as text, not executed.

The real model interprets requests. Trusted backend service functions read facts
from storage and produce the response. The chat is deliberately not a free-form
agent loop. A model-selected stop intent produces only a proposal. Its text has
no authorization value. The separate existing replay controls perform mutations.

## Deterministic risk and permission decisions

| Level | Meaning | Initial operations |
|---|---|---|
| R0 | Planning, no external effects | Capabilities, lifecycle, workflow proposal, human question |
| R1 | Authorized reads | Stored skills/recordings/status/evidence, structural preflight, visibility assertion |
| R2 | Restricted changes | Allowed local navigation, explicitly allowlisted synthetic fill, uncheck, stop/reconciliation/recovery metadata |
| R3 | Significant state change | Every click/context selection; checking a verification input |
| R4 | Critical or prohibited | Unknown/incomplete operations, code/shell/policy operations, identified critical/sensitive targets |

`safety.risk_engine.assess()` is trusted code. An LLM cannot choose a lower level.
Untrusted DOM metadata can raise risk through conservative critical-target
matching; it can never grant rights or lower risk. Known password, credential,
permission, token, deletion, installation, upload/download and related targets
are denied even with a click approval. This is an additional conservative guard,
not a complete semantic classifier for all possible business operations.

`PermissionScope` defaults to no actions/origins. `ReplayPolicy` supplies an
explicit local action set and exact configured recorder origins. Missing scope,
missing skill/URL, disallowed actor, invalid origin and cancellation fail closed.
Chat has a separate read-only scope. R4 has no approval override.

Every real browser dispatch in `BrowserExecutor` passes `SafetyKernel.authorize`
and persists an authorization event before calling Playwright. Journal failure
prevents dispatch. Runtime locator, privacy and verification checks remain
additional mandatory conditions; authorization alone does not skip them.
Visible production execution requires the manager's persistent audit sink and
execution ID; direct executor construction without them is rejected. Isolated
headless unit fixtures can inspect decisions without a persistence sink.
The authorization unit is a workflow action, not every individual Playwright
transport call. Fixed DOM inspection and synthetic evidence capture remain
internal to the configured replay/verifier context.

## Approval and evidence

- Existing start approval is still required by `StartRequest`.
- Clicks and setup clicks need explicit step approvals; blanket natural-language
  consent is never parsed as an approval.
- Checked=true requires independent synthetic ShadowBank fact comparison or an
  explicit human verification of the current step. Checked=false is preserved
  and is not described as confirmation.
- Resume rejects a changed confirmed-skill SHA-256 identity.
- Changing step context invalidates that step's previous click/verification
  evidence unless the human explicitly supplies a fresh approval.
- Field values still require exact configured origin and allowlisted fields.
  Live input type/name/privacy checks, semantic candidate intersection and unique
  visible locators remain in the existing executor.
- Network origins, redirects, downloads, extra pages and dialogs retain the
  existing local restrictions.
- Browser steps never automatically establish success. Existing ShadowBank
  comparisons and the final explicit human outcome verification remain required.

Approval evidence is constructed by trusted Python executor/control paths, not
deserialized from model output. The model has no browser, shell, filesystem or
general HTTP tool. It cannot call start, resume, reconcile or stop directly.

## Cancellation, uncertainty and recovery

There is one `ReplayManager`, one worker and one browser owner. Stop signals
cancellation before state locking/auditing, so cancellation remains fail-safe if
storage fails. Dispatch checks cancellation again immediately before Playwright.
An already dispatched action can finish; stopping cannot undo it or atomically
interrupt a remote application transaction.

Known attempts are preserved. A failed/interrupted dispatched mutation is marked
`result_state=unknown`, `reconciliation_required=true`; it is not blindly retried.
Every new replay/preflight is fenced while an uncertain execution remains
unreconciled. The operator must independently inspect actual application state
and use `POST /api/replays/{id}/reconcile` with `confirmed=true` and
`observed_result=performed|not_performed`. Unknown observations cannot release the
fence. Reconciliation does not resume a run or certify business success.

After restart, pending/running/paused executions become failed/unknown and require
reconciliation. No browser action is recovered/replayed automatically. A stopped
execution keeps the compatible API status `failed`, with `stop_requested=true`;
the UI labels it stopped. Completion is checked under the manager lock and is
forbidden after cancellation. Legacy stored completed records remain readable;
their old evidence is not retroactively rewritten into new safety audit events.

## Persistent local audit

The additive `safety_audit` table contains monotonic sequence IDs, UTC timestamps,
execution/skill IDs, canonical skill SHA-256 identity, step/action, risk, decision,
approval state, execution/verification state, policy ID and fixed safe reason
codes. It contains no conversation, parameters, DOM strings, field values or raw
provider errors. Application code only appends and reads this table.

Inspect with `GET /api/safety/audit?execution_id=...&after=0&limit=100`; paginate
with the last returned sequence. Rejections and uncertainty are retained.
Historical runs have original logs but no fabricated v0.2 audit history.

Ordinary SQLite is not tamper-proof: the local OS/database owner can change or
delete it. There is no signing, remote audit sink, retention enforcement,
encryption-at-rest guarantee or crash-atomic transaction with browser side
effects. A disk failure can prevent persistence; new browser dispatch then fails
closed. Auditing and a browser transaction are not an atomic operation.

## Local security limits and extension boundary

Recording, compiler, replay, chat and safety routes check the loopback client,
Host and Origin. Vite rewrites the Origin only for its configured local UI
addresses. Recorder and replay block HTTP redirects, so configurations use final
page URLs. Run with `127.0.0.1`, one Uvicorn worker and no public port forwarding.

This is **not identity verification**. Trusted local programs can call local
control APIs; local machine compromise is outside this boundary. Future identity
integration must authenticate the control path before minting scoped approval
evidence. It must not accept actor/risk/approval claims from model content.
OS process isolation, tenant authorization and authenticated approval grants are
deferred. Python code running inside the trusted backend can still change policy;
the product does not claim to defend against malicious trusted backend code.
