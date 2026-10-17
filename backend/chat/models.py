from typing import Literal
from pydantic import Field
from compiler.models import StrictModel
from replay.models import ReplayInput

Intent = Literal["capabilities", "lifecycle", "status", "recordings", "skills", "explain_skill",
                 "replay_status", "evidence", "preflight", "propose_workflow", "request_stop", "unsupported"]

class ModelIntent(StrictModel):
    # No risk, approval, code, URL, parameters or identifiers can be model-generated.
    intent: Intent

class ChatContext(StrictModel):
    skill_id: str | None = Field(default=None, min_length=1, max_length=128)
    session_id: str | None = Field(default=None, min_length=1, max_length=128)
    replay_id: str | None = Field(default=None, min_length=1, max_length=128)
    preflight: ReplayInput | None = None

class ChatRequest(StrictModel):
    message: str = Field(min_length=1, max_length=2000)
    context: ChatContext = Field(default_factory=ChatContext)

class ChatResponse(StrictModel):
    inference: Literal["real_provider"]
    model: str
    intent: Intent
    summary: str
    facts: dict
    control: Literal["none", "review_replay", "stop_proposal"] = "none"
    execution_claim: Literal["no_action_executed"] = "no_action_executed"
    privacy: Literal["conversation_not_persisted"] = "conversation_not_persisted"
