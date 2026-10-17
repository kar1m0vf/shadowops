from recorder.config import clean_url, local_origin
from urllib.parse import urlsplit
from .models import ActionRequest, PermissionScope
from .risk_engine import BROWSER, READS, CONTROL

def replay_scope(policy) -> PermissionScope:
    return PermissionScope(actions=list(policy.safety_actions or ()), origins=list(policy.recording.allowed_origins))

def chat_scope() -> PermissionScope:
    return PermissionScope(actions=sorted(READS))

def permitted(action: ActionRequest, scope: PermissionScope | None) -> bool:
    if scope is None or not scope.policy_id or action.action not in scope.actions:
        return False
    if action.action in BROWSER:
        if action.actor != "replay_worker" or not action.skill_id or not action.url:
            return False
        try:
            parsed = urlsplit(action.url)
            return (local_origin(action.url) in scope.origins and not parsed.query and not parsed.fragment
                    and clean_url(action.url) == action.url)
        except ValueError:
            return False
    if action.action in CONTROL:
        return action.actor == ("system" if action.action == "replay.recover" else "human_control") and bool(action.execution_id)
    return action.action in READS and action.actor in {"system", "llm", "human_control"}
