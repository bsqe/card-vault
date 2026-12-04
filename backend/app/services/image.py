from __future__ import annotations

import re
import uuid
from io import BytesIO
from pathlib import Path

from fastapi import HTTPException, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError

ALLOWED_IMAGE_FORMATS = {"PNG", "JPEG", "WEBP", "GIF", "BMP"}
SAFE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.webp$")

# Limit decoded pixel count to protect 2GB RAM hosts from decompression bombs.
Image.MAX_IMAGE_PIXELS = 40_000_000


async def save_cover_image(
    upload: UploadFile,
    uploads_dir: Path,
    *,
    max_bytes: int,
    max_width: int,
    webp_quality: int,
) -> str:
    chunks: list[bytes] = []
    total = 0
    chunk_size = 64 * 1024

    while True:
        chunk = await upload.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"图片大小超过限制（最大 {max_bytes // (1024 * 1024)}MB）",
            )
        chunks.append(chunk)

    raw_bytes = b"".join(chunks)
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="上传的图片文件为空",
        )

    try:
        with Image.open(BytesIO(raw_bytes)) as src:
            img_format = (src.format or "").upper()
            if img_format not in ALLOWED_IMAGE_FORMATS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="仅支持 PNG、JPEG、WebP、GIF、BMP 格式图片",
                )

            if getattr(src, "is_animated", False):
                src.seek(0)

            img = ImageOps.exif_transpose(src)

            has_alpha = img.mode in {"RGBA", "LA", "PA"} or (
                img.mode == "P" and "transparency" in img.info
            )
            converted = img.convert("RGBA" if has_alpha else "RGB")

            if converted.width > max_width:
                new_height = max(1, round(converted.height * max_width / converted.width))
                converted = converted.resize((max_width, new_height), Image.Resampling.LANCZOS)

            uploads_dir.mkdir(parents=True, exist_ok=True)
            filename = f"{uuid.uuid4().hex}.webp"
            target_path = uploads_dir / filename
            # Saving without exif/icc_profile automatically strips EXIF privacy metadata.
            converted.save(target_path, format="WEBP", quality=webp_quality, method=4)
            return filename
    except HTTPException:
        raise
    except Image.DecompressionBombError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="图片分辨率过大，拒绝处理",
        ) from exc
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="无法解析图片内容，请确认上传了有效图片",
        ) from exc


def resolve_safe_media_path(uploads_dir: Path, filename: str) -> Path:
    if not SAFE_FILENAME_RE.fullmatch(filename):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="图片不存在",
        )
    base_dir = uploads_dir.resolve()
    target = (base_dir / filename).resolve()
    if target.parent != base_dir or not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="图片不存在",
        )
    return target


def delete_cover_image(uploads_dir: Path, filename: str) -> None:
    if not filename or not SAFE_FILENAME_RE.fullmatch(filename):
        return
    base_dir = uploads_dir.resolve()
    target = (base_dir / filename).resolve()
    if target.parent == base_dir:
        target.unlink(missing_ok=True)
