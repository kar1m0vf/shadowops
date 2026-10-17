from fastapi import APIRouter, Depends, Query
from replay.routes import local_client
from .models import AuditEvent

def safety_router(manager):
    router = APIRouter(prefix="/api/safety", tags=["Local Safety"], dependencies=[Depends(local_client)])

    @router.get("/audit", response_model=list[AuditEvent])
    def audit(execution_id: str | None = Query(default=None, max_length=128),
              after: int = Query(default=0, ge=0), limit: int = Query(default=100, ge=1, le=500)):
        return manager.audit.list(execution_id, after, limit)

    @router.get("/policy")
    def policy():
        return {"policy_id": manager.kernel.scope.policy_id, "local_only": True, "identity_based_auth": False,
                "risk_levels": {"R0":"Planning", "R1":"Authorized reads", "R2":"Restricted changes",
                                "R3":"Explicit approval required", "R4":"Denied by default"},
                "actions": manager.kernel.scope.actions, "origins": manager.kernel.scope.origins}
    return router
