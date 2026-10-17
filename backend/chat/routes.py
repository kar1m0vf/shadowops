from fastapi import APIRouter, Depends
from compiler.routes import UTF8JSONResponse
from replay.routes import local_client
from .models import ChatRequest, ChatResponse

def chat_router(service):
    router = APIRouter(prefix="/api/chat", tags=["Local Agent Chat"], dependencies=[Depends(local_client)], default_response_class=UTF8JSONResponse)

    @router.get("/status")
    def status(): return service.status()

    @router.get("/context")
    def context(): return service.catalog()

    @router.post("/messages", response_model=ChatResponse)
    def message(request: ChatRequest): return service.respond(request)

    return router
