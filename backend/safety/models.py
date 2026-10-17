"""Bounded internal contracts; no model-supplied risk or approval fields."""
from typing import Literal
from pydantic import Field, StrictBool
from compiler.models import StrictModel

RiskLevel = Literal["R0", "R1", "R2", "R3", "R4"]
Actor = Literal["system", "replay_worker", "human_control", "llm"]

class ActionRequest(StrictModel):
    action: str = Field(min_length=1, max_length=80)
    actor: Actor
    execution_id: str | None = None
    skill_id: str | None = None
    skill_version: str | None = None
    step: int | None = None
    url: str | None = None
    checked: StrictBool | None = None
    prohibited_target: StrictBool = False

class RiskAssessment(StrictModel):
    level: RiskLevel
    reason: str

class PermissionScope(StrictModel):
    # Empty/missing scopes confer no rights. Constructed only by trusted code.
    actions: list[str] = Field(default_factory=list)
    origins: list[str] = Field(default_factory=list)
    policy_id: str = "local-single-operator-v1"

class ApprovalRequirement(StrictModel):
    kind: Literal["none", "explicit_click", "verification", "human_control", "prohibited"]
    satisfied: StrictBool = False

class PolicyDecision(StrictModel):
    action: str
    risk: RiskAssessment
    decision: Literal["allow", "deny", "require_approval"]
    reason: str
    approval: ApprovalRequirement
    policy_id: str

class AuditEvent(StrictModel):
    sequence: int | None = None
    timestamp: str
    execution_id: str | None = None
    skill_id: str | None = None
    skill_version: str | None = None
    step: int | None = None
    action: str
    risk: RiskLevel
    decision: Literal["allow", "deny", "require_approval"]
    approval_state: Literal["not_required", "required", "satisfied", "prohibited"]
    status: Literal["authorized", "rejected", "waiting", "succeeded", "failed", "unknown", "cancelled", "reconciled"]
    verification: Literal["not_verified", "verified", "unknown"] = "not_verified"
    reason: str
    policy_id: str
