"""One local worker owns its browser. SQLite holds durable status and attempt logs."""

import threading
import time
from pathlib import Path
from datetime import datetime, timezone
from uuid import uuid4

from playwright.sync_api import Error as PlaywrightError, sync_playwright

from storage import database_connection
from .browser import BrowserExecutor, ExecutionFailure, PauseReplay
from .models import ReplayRecord, ResumeRequest, StepResult
from .policy import preflight
from safety.audit import AuditStore, skill_identity
from safety.models import ActionRequest
from safety.permissions import replay_scope
from safety.policy import SafetyKernel
from safety.approvals import ApprovalEvidence


def now():
    return datetime.now(timezone.utc).isoformat()


def initialize_replay_storage(connection):
    connection.execute("CREATE TABLE IF NOT EXISTS replays (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")


class ReplayManager:
    def __init__(self, database_path, policy):
        self.path, self.policy = database_path, policy
        self.lock = threading.RLock()
        self.cancellation_lock = threading.Lock()
        self.active = None
        self.signal = threading.Event()
        self.stopped = threading.Event()
        self.thread = None
        self.request = None
        self.human_verified = set()
        self.acknowledged = set()
        self.outcome_verified = False
        self.executor = None
        self.audit = AuditStore(database_path)
        self.kernel = SafetyKernel(replay_scope(policy), self.audit)

    def save(self, record):
        with database_connection(self.path) as connection:
            connection.execute("INSERT INTO replays(id,payload) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                               (record.id, record.model_dump_json()))

    def get(self, replay_id):
        with database_connection(self.path) as connection:
            row = connection.execute("SELECT payload FROM replays WHERE id=?", (replay_id,)).fetchone()
        return ReplayRecord.model_validate_json(row[0]) if row else None

    def recover(self):
        # Never repeat a possibly executed action after a process restart.
        with database_connection(self.path) as connection:
            rows = connection.execute("SELECT payload FROM replays").fetchall()
        for row in rows:
            record = ReplayRecord.model_validate_json(row[0])
            if record.status in ("pending", "running", "paused"):
                record.status = "failed"
                record.error = "Backend restarted; browser state was lost. Inspect logs and app state before starting a new replay."
                record.result_state = "unknown"
                record.reconciliation_required = True
                action = ActionRequest(action="replay.recover", actor="system", execution_id=record.id,
                    skill_id=record.skill_id, skill_version=record.skill_version)
                decision = self.kernel.decide(action)
                self.audit.append(action, decision, "unknown", "unknown", "restart_requires_reconciliation")
                self.save(record)

    def start(self, saved, request):
        with self.lock:
            if self.thread and self.thread.is_alive():
                raise ValueError("Another replay owns the browser. Stop it before starting a new replay.")
            if self.has_unreconciled():
                raise ValueError("An uncertain execution requires independent reconciliation before another replay.")
            report = self.preflight(saved, request, confirmed=True)
            if report["errors"]:
                raise ValueError("Replay failed safety preflight.")
            record = ReplayRecord(id="replay-" + str(uuid4()), skill_id=saved.id,
                                  parameters=request.parameters, context_selection=request.context_selection,
                                  step_contexts=request.step_contexts, approved_steps=request.approved_steps,
                                  status="pending", created_at=now(), skill_version=skill_identity(saved.skill), browser_started=False)
            self.request = request.model_copy(deep=True)
            with self.cancellation_lock:
                self.active = record
                self.signal = threading.Event()
                self.stopped = threading.Event()
            self.human_verified, self.acknowledged = set(), set()
            self.outcome_verified = False
            self.executor = None
            self.save(record)
            self.thread = threading.Thread(target=self.run, args=(saved,), daemon=True, name="shadowops-replay")
            self.thread.start()
            return record.model_copy(deep=True)

    def has_unreconciled(self):
        with database_connection(self.path) as connection:
            rows = connection.execute("SELECT payload FROM replays").fetchall()
        return any(ReplayRecord.model_validate_json(row[0]).reconciliation_required for row in rows)

    def preflight(self, saved, request, *, confirmed):
        report = preflight(saved.skill, request, self.policy, confirmed=confirmed)
        if self.has_unreconciled():
            report["errors"].append("An uncertain execution requires independent reconciliation before another replay.")
            report["ready"] = report["can_start"] = False
        return report

    def resume(self, replay_id, changes: ResumeRequest, saved):
        with self.lock:
            record = self.active
            if not record or record.id != replay_id or record.status != "paused" or self.stopped.is_set():
                raise ValueError("Only the currently paused live replay can be resumed.")
            number = record.current_step
            if record.skill_version and skill_identity(saved.skill) != record.skill_version:
                raise ValueError("Saved skill identity changed. Stop and review a new execution.")
            if changes.human_verified_step is not None:
                if (changes.human_verified_step != number or not number or number > len(saved.skill.steps)
                        or saved.skill.steps[number - 1].action != "set_checked"
                        or saved.skill.steps[number - 1].checked is not True):
                    raise ValueError("Human verification must refer to the currently paused checked=true step.")
            if changes.acknowledged_step is not None:
                if (changes.acknowledged_step != number or not number or number > len(saved.skill.steps)
                        or saved.skill.steps[number - 1].action != "ask_human"):
                    raise ValueError("Acknowledgment must refer to the currently paused ask_human step.")
            if changes.outcome_verified and number != len(saved.skill.steps) + 1:
                raise ValueError("Verify the outcome only after all browser steps have finished.")
            if changes.parameters and number != 0:
                raise ValueError("Parameters cannot change after browser execution has started. Stop and start a new replay.")
            updated = self.request.model_copy(deep=True)
            updated.parameters.update(changes.parameters)
            updated.step_contexts.update(changes.step_contexts)
            changed_contexts = {int(key) for key, hint in changes.step_contexts.items()
                                if self.request.step_contexts.get(key) != hint}
            updated.approved_steps = [step for step in updated.approved_steps if step not in changed_contexts]
            self.human_verified.difference_update(changed_contexts)
            updated.approved_steps = sorted(set(updated.approved_steps + changes.approved_steps))
            # Revalidate merged requests so secrets or malformed hints never reach storage.
            updated = type(self.request).model_validate(updated.model_dump())
            report = preflight(saved.skill, updated, self.policy, confirmed=True)
            if report["errors"]:
                raise ValueError("Resume input failed preflight: " + "; ".join(report["errors"]))
            self.request = updated
            if changes.human_verified_step:
                self.human_verified.add(number)
            if changes.acknowledged_step:
                self.acknowledged.add(number)
            self.outcome_verified = changes.outcome_verified
            record.parameters = dict(updated.parameters)
            record.step_contexts = dict(updated.step_contexts)
            record.approved_steps = list(updated.approved_steps)
            record.status, record.pause_reason = "running", None
            self.save(record)
            self.signal.set()
            return record.model_copy(deep=True)

    def stop(self, replay_id=None):
        # Keep target selection and signaling atomic with run replacement.
        # Signal before state locking or audit so storage cannot delay cancellation.
        with self.cancellation_lock:
            record = self.active
            if not record or (replay_id and record.id != replay_id) or record.status not in ("pending", "running", "paused"):
                if replay_id:
                    raise ValueError("Replay is not active in this process.")
                return
            self.stopped.set()
            self.signal.set()
        action = ActionRequest(action="replay.stop", actor="human_control", execution_id=record.id,
            skill_id=record.skill_id, skill_version=record.skill_version)
        decision = self.kernel.authorize(action, ApprovalEvidence(human_control=True))
        if decision.decision != "allow":
            raise ValueError("Safety policy denied stop control.")
        with self.lock:
            # The worker may have persisted cancellation and the operator may
            # already have reconciled this run while authorization was recorded.
            if not record.stop_requested:
                record.stop_requested = True
                self.save(record)

    def reconcile(self, replay_id, changes):
        with self.lock:
            record = self.get(replay_id)
            if record is None or record.status != "failed" or not record.reconciliation_required:
                raise ValueError("Only a failed uncertain execution can be reconciled after inspecting actual application state.")
            action = ActionRequest(action="replay.reconcile", actor="human_control", execution_id=record.id,
                skill_id=record.skill_id, skill_version=record.skill_version)
            decision = self.kernel.authorize(action, ApprovalEvidence(human_control=changes.confirmed))
            if decision.decision != "allow":
                raise ValueError("Safety policy denied reconciliation.")
            self.audit.append(action, decision, "reconciled", reason="human_inspected_" + changes.observed_result)
            record.reconciliation_required = False
            record.reconciled_at = now()
            self.save(record)
            return record

    def log(self, number, action, source, status, detail):
        with self.lock:
            self.active.results.append(StepResult(step=number, action=action, source_event_id=source,
                                                   status=status, detail=detail, timestamp=now()))
            self.save(self.active)

    def pause(self, number, action, source, reason):
        # Capture on the browser's owning thread. Only the isolated synthetic
        # demo verifier exposes review facts; generic sites get no screenshot/data.
        screenshot, evidence = None, None
        if self.executor and self.executor.verifier:
            try:
                evidence = self.executor.verifier.review_evidence(self.executor.page)
                if evidence is not None:
                    directory = Path(__file__).resolve().parents[1] / "data" / self.active.id
                    directory.mkdir(parents=True, exist_ok=True)
                    path = directory / f"review-step-{number}.png"
                    self.executor.page.screenshot(path=str(path), full_page=True)
                    screenshot = str(path)
            except PlaywrightError:
                reason += " Review screenshot unavailable; inspect the visible browser."
        with self.lock:
            self.signal.clear()
            if self.stopped.is_set():
                raise ExecutionFailure("Replay stopped by human/backend shutdown.")
            self.active.status = "paused"
            self.active.current_step = number
            self.active.pause_reason = reason
            self.active.review_screenshot = screenshot
            self.active.review_evidence = evidence
            self.log(number, action, source, "paused", reason)
        deadline = time.monotonic() + self.policy.pause_seconds
        while not self.signal.wait(0.1):
            if time.monotonic() >= deadline:
                raise ExecutionFailure("Paused replay expired. Browser closed; no automatic retry.")
        if self.stopped.is_set():
            raise ExecutionFailure("Replay stopped by human/backend shutdown.")

    def attempt(self, number, action, source, callback):
        while True:
            if self.stopped.is_set():
                raise ExecutionFailure("Replay stopped by human/backend shutdown.")
            with self.lock:
                self.active.status, self.active.current_step = "running", number
                self.active.pause_reason = None
                self.save(self.active)
            try:
                if self.executor:
                    self.executor.dispatch_started = False
                    self.executor.last_action = self.executor.last_decision = None
                detail = callback()
            except PauseReplay as error:
                self.audit_attempt("waiting")
                self.pause(number, action, source, str(error))
                continue  # Paused actions were not performed; retry only that step.
            except (PlaywrightError, AssertionError):
                self.unknown_if_dispatched()
                self.audit_attempt("unknown" if self.active.reconciliation_required else "failed")
                self.log(number, action, source, "failed", "Browser action/assertion failed; inspect visible app state. No retry was made.")
                raise ExecutionFailure("Browser action/assertion failed at step " + str(number)) from None
            except ExecutionFailure as error:
                self.unknown_if_dispatched()
                self.audit_attempt("unknown" if self.active.reconciliation_required else "failed")
                self.log(number, action, source, "failed", str(error))
                raise
            self.log(number, action, source, "succeeded", detail)
            self.active.result_state = "known"
            self.audit_attempt("succeeded")
            if self.stopped.is_set():
                self.unknown_if_dispatched()
                self.audit_attempt("unknown" if self.active.reconciliation_required else "cancelled")
                raise ExecutionFailure("Replay stopped; inspect the last action before retrying.")
            return

    def audit_attempt(self, status):
        if self.executor and self.executor.last_action and self.executor.last_decision:
            decision = self.executor.last_decision
            if not self.executor.dispatch_started and status in {"failed", "waiting"}:
                decision = decision.model_copy(update={"decision":"require_approval" if status == "waiting" else "deny", "reason":"runtime_constraint_or_review_required"})
            self.audit.append(self.executor.last_action, decision, status,
                "unknown" if status == "unknown" else "not_verified", "action_" + status)

    def unknown_if_dispatched(self):
        if self.executor and self.executor.dispatch_started and self.executor.last_action and self.executor.last_action.action in {"click", "select_context", "fill", "set_checked", "navigate"}:
            self.active.result_state = "unknown"
            self.active.reconciliation_required = True

    def run(self, saved):
        try:
            while True:
                report = preflight(saved.skill, self.request, self.policy, confirmed=True)
                if not report["missing_parameters"]:
                    break
                self.pause(0, "parameters", None, "Human input required: " + ", ".join(report["missing_parameters"]))
            with sync_playwright() as playwright:
                if self.stopped.is_set():
                    raise ExecutionFailure("Replay stopped before browser launch.")
                browser = playwright.chromium.launch(headless=self.policy.headless)
                with self.lock:
                    self.active.browser_started = True
                    self.save(self.active)
                try:
                    context = browser.new_context(service_workers="block", accept_downloads=False)
                    blocked = []

                    def route_request(route):
                        if not self.policy.recording.allows(route.request.url):
                            blocked.append(True)
                            route.abort("blockedbyclient")
                            return
                        # Never follow redirects outside the loopback policy. For
                        # this minimal local engine all HTTP redirects are blocked.
                        response = route.fetch(max_redirects=0, timeout=self.policy.timeout_ms)
                        if 300 <= response.status < 400:
                            blocked.append(True)
                            route.abort("blockedbyclient")
                        else:
                            route.fulfill(response=response)

                    context.route("**/*", route_request)
                    def websocket(route):
                        url = route.url.replace("ws://", "http://", 1).replace("wss://", "https://", 1)
                        if self.policy.recording.allows(url):
                            route.connect_to_server()
                        else:
                            blocked.append(True)
                            route.close()
                    context.route_web_socket("**/*", websocket)
                    page = context.new_page()
                    page.set_default_timeout(self.policy.timeout_ms)
                    page.on("dialog", lambda dialog: dialog.dismiss())
                    context.on("page", lambda extra: extra.close() if extra != page else None)
                    executor = BrowserExecutor(page, self.policy, saved.skill, kernel=self.kernel,
                        execution_id=self.active.id, skill_id=saved.id, cancelled=self.stopped.is_set)
                    self.executor = executor
                    for number, step in enumerate(saved.skill.steps, 1):
                        self.attempt(number, step.action, step.source_event_id,
                                     lambda n=number, s=step: executor.execute(
                                         n, s, self.request, human_verified=n in self.human_verified,
                                         acknowledged=n in self.acknowledged))
                        if blocked:
                            raise ExecutionFailure("A request/redirect outside the local browser policy was blocked; execution stopped.")
                        if number == 1 and self.request.context_selection:
                            self.attempt(0, "select_context", None, lambda: executor.select_context(self.request))
                    if executor.outcome_verified:
                        self.log(len(saved.skill.steps) + 1, "verify_outcome", None, "succeeded",
                                 "Synthetic demo confirmation independently matched the verified request/payment. Case: " + executor.verifier.confirmation)
                    # SavedSkill requires human verification of every success
                    # condition; an adapter cannot interpret arbitrary prose.
                    while not self.outcome_verified:
                        self.pause(len(saved.skill.steps) + 1, "verify_outcome", None,
                                   "Browser steps finished. Inspect the visible app, verification logs and every saved success condition; explicitly submit outcome_verified=true only if all are satisfied.")
                    self.log(len(saved.skill.steps) + 1, "verify_outcome", None, "succeeded", "Human explicitly verified all saved success conditions.")
                    with self.lock:
                        with self.cancellation_lock:
                            if self.stopped.is_set():
                                raise ExecutionFailure("Replay stopped before final completion.")
                            self.active.status = "completed"
                        self.active.outcome_verified = True
                        self.active.pause_reason = None
                        self.save(self.active)
                        action = ActionRequest(action="assert_visible", actor="replay_worker", execution_id=self.active.id,
                            skill_id=saved.id, skill_version=self.active.skill_version, url=page.url)
                        self.audit.append(action, self.kernel.decide(action), "succeeded", "verified", "human_outcome_verified")
                finally:
                    browser.close()
        except Exception as error:
            with self.lock:
                self.unknown_if_dispatched()
                with self.cancellation_lock:
                    self.active.status = "failed"
                    cancelled = self.stopped.is_set()
                self.active.stop_requested = self.active.stop_requested or cancelled
                self.active.outcome_verified = False
                self.active.error = str(error) if isinstance(error, ExecutionFailure) else "Replay worker failed (" + type(error).__name__ + "). Inspect local configuration/browser installation; no retry was made."
                self.active.pause_reason = None
                self.save(self.active)
                if cancelled:
                    action = ActionRequest(action="replay.stop", actor="human_control", execution_id=self.active.id,
                        skill_id=self.active.skill_id, skill_version=self.active.skill_version)
                    self.audit.append(action, self.kernel.decide(action, ApprovalEvidence(human_control=True)),
                        "cancelled", "unknown" if self.active.reconciliation_required else "not_verified", "execution_cancelled")
