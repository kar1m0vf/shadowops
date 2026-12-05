"""Minimal browser-event recording API for ShadowOps."""

import logging
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Path as PathParameter, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exception_handlers import http_exception_handler
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.responses import JSONResponse
from event_models import BrowserEvent, RecordedEvent
from storage import database_connection, load_events
from compiler.provider import LLMProvider
from compiler.routes import compiler_router, initialize_compiler_storage
from replay.policy import ReplayPolicy
from replay.routes import local_client, replay_router
from replay.runner import ReplayManager, initialize_replay_storage
from safety.audit import initialize_audit_storage
from safety.models import ActionRequest
from safety.routes import safety_router
from chat.service import ChatService
from chat.routes import chat_router


def create_app(
    database_path: Path | None = None, *, development: bool | None = None,
    llm_provider: LLMProvider | None = None,
    replay_policy: ReplayPolicy | None = None,
) -> FastAPI:
    database_path = (
        Path(database_path)
        if database_path is not None
        else Path(__file__).resolve().parent / "data" / "events.sqlite3"
    )
    if development is None:
        development = os.getenv("SHADOWOPS_ENV", "production") == "development"
    replay_manager = ReplayManager(database_path, replay_policy or ReplayPolicy.default())

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        database_path.parent.mkdir(parents=True, exist_ok=True)
        with database_connection(database_path) as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    payload TEXT NOT NULL
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS events_session_order "
                "ON events (session_id, id)"
            )
            initialize_compiler_storage(connection)
            initialize_replay_storage(connection)
            initialize_audit_storage(connection)
        replay_manager.recover()
        try:
            yield
        finally:
            replay_manager.stop()
            if replay_manager.thread:
                replay_manager.thread.join(timeout=10)

    application = FastAPI(title="ShadowOps Backend", lifespan=lifespan)
    application.include_router(
        compiler_router(database_path, llm_provider), dependencies=[Depends(local_client)]
    )
    application.include_router(replay_router(database_path, replay_manager))
    application.state.replay_manager = replay_manager
    chat_service = ChatService(database_path, replay_manager, llm_provider)
    application.state.chat_service = chat_service
    application.include_router(chat_router(chat_service))
    application.include_router(safety_router(replay_manager))

    @application.middleware("http")
    async def bound_chat_body(request: Request, call_next):
        if request.url.path == "/api/chat/messages" and request.method == "POST":
            body = bytearray()
            async for chunk in request.stream():
                body.extend(chunk)
                if len(body) > 16384:
                    action = ActionRequest(action="oversized_request", actor="system")
                    replay_manager.audit.append(action, replay_manager.kernel.decide(action), reason="chat_request_size_limit")
                    return JSONResponse(status_code=413, content={"detail":"Chat request exceeds the 16 KB limit; nothing was sent to the model."})
            request._body = bytes(body)
        return await call_next(request)

    @application.exception_handler(StarletteHTTPException)
    async def local_control_error(request: Request, error: StarletteHTTPException):
        if request.url.path.startswith(("/api/replays", "/api/chat", "/api/safety")) and error.status_code >= 400:
            action = ActionRequest(action="rejected_request", actor="system")
            replay_manager.audit.append(action, replay_manager.kernel.decide(action), reason="request_rejected_http_" + str(error.status_code))
        return await http_exception_handler(request, error)

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        if request.url.path.startswith(("/api/replays", "/api/chat", "/api/safety")):
            action = ActionRequest(action="invalid_request", actor="system")
            replay_manager.audit.append(action, replay_manager.kernel.decide(action), reason="invalid_request_schema")
            # Pydantic's default error body echoes inputs, including rejected secrets.
            return JSONResponse(status_code=422, content={"detail": "Invalid local control input. Use the Swagger schema; sensitive values and implicit approval are forbidden."})
        return await request_validation_exception_handler(request, error)

    if development:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=["http://localhost:5173"],
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type"],
            allow_credentials=False,
        )

    @application.exception_handler(sqlite3.Error)
    async def storage_error(request: Request, error: sqlite3.Error) -> JSONResponse:
        logging.getLogger(__name__).error("SQLite operation failed; request details omitted.")
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Event storage is temporarily unavailable. Try again."},
        )

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "shadowops-backend"}

    @application.post(
        "/api/events", response_model=RecordedEvent, status_code=status.HTTP_201_CREATED,
        dependencies=[Depends(local_client)],
    )
    def record_event(event: BrowserEvent) -> RecordedEvent:
        with database_connection(database_path) as connection:
            cursor = connection.execute(
                "INSERT INTO events (session_id, payload) VALUES (?, ?)",
                (event.session_id, event.model_dump_json()),
            )
            event_id = cursor.lastrowid
        return RecordedEvent(id=event_id, **event.model_dump())

    @application.get(
        "/api/events/{session_id}", response_model=list[RecordedEvent],
        dependencies=[Depends(local_client)],
    )
    def get_events(
        session_id: Annotated[str, PathParameter(min_length=1, max_length=128)],
    ) -> list[RecordedEvent]:
        return load_events(database_path, session_id)

    return application


app = create_app()
