from __future__ import annotations

import asyncio
import mimetypes
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse

from app.config import load_settings
from app.db import init_db
from app.routers import auth, cards, credentials, media, plans
from app.security import LoginRateLimiter
from app.services.notifier import run_reminder_loop

mimetypes.add_type("application/manifest+json", ".webmanifest")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings, fernet = load_settings()
    init_db(settings.db_path, settings.uploads_dir)
    app.state.settings = settings
    app.state.fernet = fernet
    app.state.rate_limiter = LoginRateLimiter()

    reminder_task = asyncio.create_task(run_reminder_loop(settings))
    try:
        yield
    finally:
        reminder_task.cancel()
        with suppress(asyncio.CancelledError):
            await reminder_task


app = FastAPI(
    title="Personal Card Vault",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

app.include_router(auth.router)
app.include_router(cards.router)
app.include_router(credentials.router)
app.include_router(plans.router)
app.include_router(media.router)


@app.get("/api/health", tags=["system"])
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend(full_path: str, request: Request) -> FileResponse:
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="接口不存在")

    dist_dir = request.app.state.settings.frontend_dist_dir
    index_file = dist_dir / "index.html"
    if not dist_dir.is_dir() or not index_file.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="前端静态资源尚未构建（当前仅提供 /api 接口）",
        )

    base = dist_dir.resolve()
    if full_path:
        candidate = (base / full_path).resolve()
        if base in candidate.parents and candidate.is_file():
            headers = (
                {"Cache-Control": "public, max-age=31536000, immutable"}
                if full_path.startswith("assets/")
                else {"Cache-Control": "no-cache"}
            )
            return FileResponse(candidate, headers=headers)

    return FileResponse(index_file, headers={"Cache-Control": "no-cache"})
