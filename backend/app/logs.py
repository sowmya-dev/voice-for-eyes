"""/api/log: the browser's log entries, each written to the Docker log as one line marked "browser"."""
import json
from collections import deque
from typing import Literal

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from .config import app_log, begin_call
from .guard import too_many_calls

router = APIRouter()
MAX_ENTRY_CHARS = 4000
LOG_BATCHES_PER_MINUTE = 120  # one batch every 2 s per open page leaves room for several pages
log_batches: deque = deque()


class LogEntry(BaseModel):
    at: float
    turnId: int | None = None
    stage: str = Field(min_length=1, max_length=60)
    durationMs: float | None = None
    outcome: Literal["ok", "error"]
    code: str | None = Field(default=None, max_length=120)
    detail: dict[str, str | int | float | bool | None] | None = None

    @field_validator("detail")
    @classmethod
    def few_fields(cls, detail):
        if detail is not None and len(detail) > 20:
            raise ValueError("at most 20 detail fields")
        return detail


class LogBatch(BaseModel):
    entries: list[LogEntry] = Field(min_length=1, max_length=50)

    @field_validator("entries")
    @classmethod
    def short_entries(cls, entries):
        if any(len(entry.model_dump_json(exclude_none=True)) > MAX_ENTRY_CHARS for entry in entries):
            raise ValueError(f"an entry is longer than {MAX_ENTRY_CHARS} characters")
        return entries


@router.post("/api/log")
async def write_log(batch: LogBatch):
    if too_many_calls(log_batches, LOG_BATCHES_PER_MINUTE):
        return JSONResponse({"error": "rate_limited"}, status_code=429)
    for entry in batch.entries:
        begin_call(f"{entry.stage}@turn{entry.turnId}" if entry.turnId is not None else entry.stage, numbered=False)
        app_log.info("browser %s", json.dumps(entry.model_dump(exclude_none=True), ensure_ascii=False))
    return Response(status_code=204)
