from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse

from app.security import require_auth
from app.services.image import resolve_safe_media_path

router = APIRouter(prefix="/api/media", tags=["media"], dependencies=[Depends(require_auth)])


@router.get("/{filename}")
def get_cover_image(filename: str, request: Request) -> FileResponse:
    settings = request.app.state.settings
    media_path = resolve_safe_media_path(settings.uploads_dir, filename)
    return FileResponse(
        path=media_path,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=86400"},
    )
