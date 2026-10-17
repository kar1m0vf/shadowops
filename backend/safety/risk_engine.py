"""Risk comes exclusively from this code, never from DOM labels or an LLM."""
from .models import ActionRequest, RiskAssessment
import re

CRITICAL_TARGET = re.compile(r"password|passwd|credential|secret|api.?key|token|authenticat|authoriz|permission|delete|destroy|erase|format.?disk|shutdown|install|upload|download|withdraw|wire.?transfer", re.I)

def critical_target(metadata: str) -> bool:
    # Untrusted target text may raise risk, but can never grant/lower permission.
    return bool(CRITICAL_TARGET.search(metadata))

READS = {"chat.capabilities", "chat.lifecycle", "chat.status", "chat.recordings", "chat.skills",
         "chat.explain_skill", "chat.replay_status", "chat.evidence", "chat.preflight", "chat.propose_workflow"}
BROWSER = {"navigate", "click", "select_context", "fill", "set_checked", "assert_visible", "ask_human"}
CONTROL = {"replay.stop", "replay.reconcile", "replay.recover"}

def assess(action: ActionRequest) -> RiskAssessment:
    if action.prohibited_target:
        return RiskAssessment(level="R4", reason="critical_target_denied")
    if action.action in READS:
        return RiskAssessment(level="R0" if action.action in {"chat.capabilities", "chat.lifecycle", "chat.propose_workflow"} else "R1", reason="bounded_read_only")
    if action.action in CONTROL:
        return RiskAssessment(level="R2", reason="independent_local_control")
    levels = {"navigate": "R2", "fill": "R2", "assert_visible": "R1", "ask_human": "R0",
              "click": "R3", "select_context": "R3", "set_checked": "R3" if action.checked is True else "R2"}
    if action.action not in levels or (action.action == "set_checked" and action.checked is None):
        return RiskAssessment(level="R4", reason="unknown_or_incomplete_action")
    return RiskAssessment(level=levels[action.action], reason="conservative_browser_classification")
