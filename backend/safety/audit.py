"""Append-oriented SQLite journal. No prompts, DOM strings, parameters or secrets."""
from datetime import datetime, timezone
from hashlib import sha256
from storage import database_connection
from .models import ActionRequest, AuditEvent, PolicyDecision
from .risk_engine import READS, BROWSER, CONTROL

def skill_identity(skill) -> str:
    return sha256(skill.model_dump_json().encode("utf-8")).hexdigest()

def initialize_audit_storage(connection):
    connection.execute("CREATE TABLE IF NOT EXISTS safety_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, execution_id TEXT, payload TEXT NOT NULL)")
    connection.execute("CREATE INDEX IF NOT EXISTS safety_audit_execution ON safety_audit(execution_id,id)")

class AuditStore:
    def __init__(self, path): self.path = path

    def append(self, action: ActionRequest, decision: PolicyDecision, status=None, verification="not_verified", reason=None):
        event = AuditEvent(timestamp=datetime.now(timezone.utc).isoformat(), execution_id=action.execution_id,
            skill_id=action.skill_id, skill_version=action.skill_version, step=action.step,
            action=action.action if action.action in READS | BROWSER | CONTROL else "unknown",
            risk=decision.risk.level, decision=decision.decision,
            approval_state="not_required" if decision.approval.kind == "none" else "satisfied" if decision.approval.satisfied else "prohibited" if decision.risk.level == "R4" else "required",
            status=status or {"allow": "authorized", "deny": "rejected", "require_approval": "waiting"}[decision.decision],
            verification=verification, reason=reason or decision.reason, policy_id=decision.policy_id)
        with database_connection(self.path) as connection:
            connection.execute("INSERT INTO safety_audit(execution_id,payload) VALUES (?,?)", (action.execution_id, event.model_dump_json()))
        return event

    def list(self, execution_id=None, after=0, limit=100):
        with database_connection(self.path) as connection:
            rows = connection.execute("SELECT id,payload FROM safety_audit WHERE id>? AND (? IS NULL OR execution_id=?) ORDER BY id LIMIT ?",
                                      (after, execution_id, execution_id, limit)).fetchall()
        return [AuditEvent.model_validate_json(row[1]).model_copy(update={"sequence":row[0]}) for row in rows]
