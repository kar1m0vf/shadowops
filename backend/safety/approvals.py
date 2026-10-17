"""Evidence supplied by trusted executor/control paths, never parsed from text."""
from dataclasses import dataclass
from .models import ActionRequest, ApprovalRequirement

@dataclass(frozen=True)
class ApprovalEvidence:
    click: bool = False
    human_verified: bool = False
    independently_verified: bool = False
    human_control: bool = False

def requirement(action: ActionRequest, evidence: ApprovalEvidence) -> ApprovalRequirement:
    if action.action in {"click", "select_context"}:
        return ApprovalRequirement(kind="explicit_click", satisfied=action.actor == "replay_worker" and evidence.click)
    if action.action == "set_checked" and action.checked is True:
        return ApprovalRequirement(kind="verification", satisfied=action.actor == "replay_worker" and (evidence.human_verified or evidence.independently_verified))
    if action.action in {"replay.stop", "replay.reconcile"}:
        return ApprovalRequirement(kind="human_control", satisfied=action.actor == "human_control" and evidence.human_control)
    return ApprovalRequirement(kind="none", satisfied=True)
