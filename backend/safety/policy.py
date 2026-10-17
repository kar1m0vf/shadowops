from .models import ActionRequest, PermissionScope, PolicyDecision, ApprovalRequirement
from .risk_engine import assess
from .permissions import permitted
from .approvals import ApprovalEvidence, requirement

class SafetyKernel:
    def __init__(self, scope: PermissionScope | None, audit=None):
        self.scope, self.audit = scope, audit

    def decide(self, action: ActionRequest, evidence: ApprovalEvidence | None = None, *, cancelled=False) -> PolicyDecision:
        risk = assess(action)
        approval = requirement(action, evidence or ApprovalEvidence())
        decision, reason = "allow", "policy_and_approval_satisfied"
        if risk.level == "R4":
            decision, reason = "deny", "critical_or_unknown_action_denied"
            approval = ApprovalRequirement(kind="prohibited")
        elif cancelled:
            decision, reason = "deny", "execution_cancelled"
        elif not permitted(action, self.scope):
            decision, reason = "deny", "missing_permission_or_context"
        elif not approval.satisfied:
            decision, reason = "require_approval", "independent_approval_required"
        return PolicyDecision(action=action.action if risk.level != "R4" else "unknown", risk=risk,
            decision=decision, reason=reason, approval=approval, policy_id=self.scope.policy_id if self.scope else "missing")

    def authorize(self, action, evidence=None, *, cancelled=False):
        decision = self.decide(action, evidence, cancelled=cancelled)
        # Persistence failure prevents dispatch: audit is written before the action.
        if self.audit is not None:
            self.audit.append(action, decision)
        return decision
