from __future__ import annotations

import json
import re
import sqlite3
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from pydantic import BaseModel

from app.db import db_session, utc_now_iso
from app.security import decrypt_secret, encrypt_secret, require_auth
from app.services.image import delete_cover_image, save_cover_image

router = APIRouter(prefix="/api", tags=["cards"], dependencies=[Depends(require_auth)])

BLOCKED_SCHEMES = {
    "javascript",
    "vbscript",
    "data",
    "file",
    "blob",
    "mailto",
    "tel",
    "ftp",
    "ftps",
    "ws",
    "wss",
    "about",
    "chrome",
    "edge",
    "view-source",
}

SCHEME_WITH_SLASHES_RE = re.compile(r"^([a-zA-Z][a-zA-Z0-9+.-]*)://")
SCHEME_COLON_RE = re.compile(r"^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$")
PORT_SUFFIX_RE = re.compile(r"^(\d{1,5})(?:[/?#].*)?$")


class CardOut(BaseModel):
    id: int
    title: str
    url: str
    username: str
    has_password: bool
    tags: list[str]
    notes: str
    cover_url: str | None
    created_at: str
    updated_at: str


class CardListResponse(BaseModel):
    items: list[CardOut]
    total: int


class RevealPasswordResponse(BaseModel):
    id: int
    password: str


class DeleteCardResponse(BaseModel):
    deleted: bool
    id: int


class TagItem(BaseModel):
    name: str
    count: int


class TagListResponse(BaseModel):
    tags: list[TagItem]


def normalize_url(raw_url: str) -> str:
    val = raw_url.strip()
    if not val:
        return ""
    if len(val) > 2048:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网址长度不能超过 2048 个字符",
        )
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in val):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网址不能包含空格或控制字符",
        )
    if val.startswith("//"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网址格式无效，请以 http://、https:// 或域名开头",
        )

    full_match = SCHEME_WITH_SLASHES_RE.match(val)
    if full_match:
        scheme = full_match.group(1).lower()
        if scheme not in {"http", "https"}:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="仅支持 http:// 或 https:// 协议的网址",
            )
        normalized = f"{scheme}://{val[full_match.end():]}"
    else:
        colon_match = SCHEME_COLON_RE.match(val)
        if colon_match:
            prefix = colon_match.group(1).lower()
            rest = colon_match.group(2)
            if prefix in BLOCKED_SCHEMES or prefix in {"http", "https"}:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="不支持的网址协议或格式有误",
                )
            port_match = PORT_SUFFIX_RE.match(rest)
            if port_match and 1 <= int(port_match.group(1)) <= 65535:
                normalized = f"https://{val}"
            else:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="仅支持 http:// 或 https:// 协议的网址",
                )
        else:
            normalized = f"https://{val}"

    parsed = urlsplit(normalized)
    try:
        _ = parsed.port
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网址端口号格式无效",
        ) from exc

    if parsed.scheme not in {"http", "https"} or not parsed.netloc or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网址格式无效，请检查域名或地址",
        )
    return normalized


def parse_tags(raw_tags: str) -> list[str]:
    text = raw_tags.strip()
    if not text:
        return []

    raw_items: list[str]
    if text.startswith("["):
        try:
            loaded = json.loads(text)
        except json.JSONDecodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="标签格式无效，期望为 JSON 数组或逗号分隔文本",
            ) from exc
        if not isinstance(loaded, list):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="标签字段必须为数组",
            )
        raw_items = [str(item) for item in loaded]
    else:
        raw_items = re.split(r"[,，;；]+", text)

    cleaned: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        tag = item.strip()
        if not tag:
            continue
        if len(tag) > 32:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="单个标签长度不能超过 32 个字符",
            )
        if tag not in seen:
            seen.add(tag)
            cleaned.append(tag)
    if len(cleaned) > 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="单张卡片最多添加 20 个标签",
        )
    return cleaned


def _validate_text_fields(title: str, username: str, password: str, notes: str) -> tuple[str, str, str, str]:
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网站名称不能为空",
        )
    if len(clean_title) > 120:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="网站名称不能超过 120 个字符",
        )

    clean_username = username.strip()
    if len(clean_username) > 200:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="账号长度不能超过 200 个字符",
        )
    if len(password) > 500:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="密码长度不能超过 500 个字符",
        )
    if len(notes) > 5000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="备注长度不能超过 5000 个字符",
        )
    return clean_title, clean_username, password, notes.strip()


def _row_to_card_out(row: sqlite3.Row) -> CardOut:
    try:
        tags = json.loads(row["tags"]) if row["tags"] else []
        if not isinstance(tags, list):
            tags = []
    except json.JSONDecodeError:
        tags = []

    cover_image = row["cover_image"] or ""
    return CardOut(
        id=row["id"],
        title=row["title"],
        url=row["url"],
        username=row["username"],
        has_password=bool(row["password_enc"]),
        tags=[str(t) for t in tags],
        notes=row["notes"],
        cover_url=f"/api/media/{cover_image}" if cover_image else None,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/cards", response_model=CardListResponse)
def list_cards(
    request: Request,
    response: Response,
    q: str = Query(default="", max_length=200),
    tag: str = Query(default="", max_length=64),
) -> CardListResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings

    clauses: list[str] = []
    params: list[object] = []

    keyword = q.strip()
    if keyword:
        pattern = f"%{_escape_like(keyword)}%"
        clauses.append(
            "(title LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' "
            "OR notes LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\')"
        )
        params.extend([pattern, pattern, pattern, pattern])

    clean_tag = tag.strip()
    if clean_tag:
        clauses.append(
            "EXISTS (SELECT 1 FROM json_each(cards.tags) WHERE json_each.value = ?)"
        )
        params.append(clean_tag)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, title, url, username, password_enc, tags, notes, cover_image, created_at, updated_at
        FROM cards
        {where_sql}
        ORDER BY updated_at DESC, id DESC
    """

    with db_session(settings.db_path) as conn:
        rows = conn.execute(sql, params).fetchall()

    items = [_row_to_card_out(row) for row in rows]
    return CardListResponse(items=items, total=len(items))


@router.post("/cards", response_model=CardOut, status_code=status.HTTP_201_CREATED)
async def create_card(
    request: Request,
    title: str = Form(...),
    url: str = Form(""),
    username: str = Form(""),
    password: str = Form(""),
    tags: str = Form("[]"),
    notes: str = Form(""),
    cover: UploadFile | None = File(None),
) -> CardOut:
    settings = request.app.state.settings
    fernet = request.app.state.fernet

    clean_title, clean_username, raw_password, clean_notes = _validate_text_fields(
        title, username, password, notes
    )
    clean_url = normalize_url(url)
    clean_tags = parse_tags(tags)
    password_enc = encrypt_secret(fernet, raw_password)

    new_cover_filename = ""
    if cover is not None and cover.filename:
        new_cover_filename = await save_cover_image(
            cover,
            settings.uploads_dir,
            max_bytes=settings.max_upload_bytes,
            max_width=settings.max_image_width,
            webp_quality=settings.webp_quality,
        )

    now_iso = utc_now_iso()
    try:
        with db_session(settings.db_path) as conn:
            cursor = conn.execute(
                """
                INSERT INTO cards (
                    title, url, username, password_enc, tags, notes, cover_image, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_title,
                    clean_url,
                    clean_username,
                    password_enc,
                    json.dumps(clean_tags, ensure_ascii=False),
                    clean_notes,
                    new_cover_filename,
                    now_iso,
                    now_iso,
                ),
            )
            card_id = cursor.lastrowid
            row = conn.execute(
                """
                SELECT id, title, url, username, password_enc, tags, notes, cover_image, created_at, updated_at
                FROM cards
                WHERE id = ?
                """,
                (card_id,),
            ).fetchone()
    except Exception:
        if new_cover_filename:
            delete_cover_image(settings.uploads_dir, new_cover_filename)
        raise

    assert row is not None
    return _row_to_card_out(row)


@router.put("/cards/{card_id}", response_model=CardOut)
async def update_card(
    card_id: int,
    request: Request,
    title: str = Form(...),
    url: str = Form(""),
    username: str = Form(""),
    password: str = Form(""),
    clear_password: bool = Form(False),
    tags: str = Form("[]"),
    notes: str = Form(""),
    remove_cover: bool = Form(False),
    cover: UploadFile | None = File(None),
) -> CardOut:
    settings = request.app.state.settings
    fernet = request.app.state.fernet

    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            "SELECT id, password_enc, cover_image FROM cards WHERE id = ?",
            (card_id,),
        ).fetchone()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="卡片不存在")

    clean_title, clean_username, raw_password, clean_notes = _validate_text_fields(
        title, username, password, notes
    )
    clean_url = normalize_url(url)
    clean_tags = parse_tags(tags)

    if raw_password != "":
        next_password_enc = encrypt_secret(fernet, raw_password)
    elif clear_password:
        next_password_enc = ""
    else:
        next_password_enc = existing["password_enc"]

    old_cover = existing["cover_image"] or ""
    uploaded_cover = ""
    if cover is not None and cover.filename:
        uploaded_cover = await save_cover_image(
            cover,
            settings.uploads_dir,
            max_bytes=settings.max_upload_bytes,
            max_width=settings.max_image_width,
            webp_quality=settings.webp_quality,
        )
        next_cover = uploaded_cover
    elif remove_cover:
        next_cover = ""
    else:
        next_cover = old_cover

    now_iso = utc_now_iso()
    try:
        with db_session(settings.db_path) as conn:
            cursor = conn.execute(
                """
                UPDATE cards
                SET title = ?, url = ?, username = ?, password_enc = ?,
                    tags = ?, notes = ?, cover_image = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    clean_title,
                    clean_url,
                    clean_username,
                    next_password_enc,
                    json.dumps(clean_tags, ensure_ascii=False),
                    clean_notes,
                    next_cover,
                    now_iso,
                    card_id,
                ),
            )
            if cursor.rowcount == 0:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="卡片不存在")
            row = conn.execute(
                """
                SELECT id, title, url, username, password_enc, tags, notes, cover_image, created_at, updated_at
                FROM cards
                WHERE id = ?
                """,
                (card_id,),
            ).fetchone()
    except Exception:
        if uploaded_cover:
            delete_cover_image(settings.uploads_dir, uploaded_cover)
        raise

    if old_cover and old_cover != next_cover:
        delete_cover_image(settings.uploads_dir, old_cover)

    assert row is not None
    return _row_to_card_out(row)


@router.delete("/cards/{card_id}", response_model=DeleteCardResponse)
def delete_card(card_id: int, request: Request) -> DeleteCardResponse:
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            "SELECT cover_image FROM cards WHERE id = ?",
            (card_id,),
        ).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="卡片不存在")
        old_cover = existing["cover_image"] or ""
        conn.execute("DELETE FROM cards WHERE id = ?", (card_id,))

    if old_cover:
        delete_cover_image(settings.uploads_dir, old_cover)

    return DeleteCardResponse(deleted=True, id=card_id)


@router.post("/cards/{card_id}/reveal", response_model=RevealPasswordResponse)
def reveal_password(
    card_id: int,
    request: Request,
    response: Response,
) -> RevealPasswordResponse:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"

    settings = request.app.state.settings
    fernet = request.app.state.fernet

    with db_session(settings.db_path) as conn:
        row = conn.execute(
            "SELECT id, password_enc FROM cards WHERE id = ?",
            (card_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="卡片不存在")

    plaintext = decrypt_secret(fernet, row["password_enc"] or "")
    return RevealPasswordResponse(id=card_id, password=plaintext)


@router.get("/tags", response_model=TagListResponse)
def list_tags(request: Request, response: Response) -> TagListResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings

    with db_session(settings.db_path) as conn:
        rows = conn.execute(
            """
            SELECT j.value AS name, COUNT(*) AS count
            FROM cards, json_each(cards.tags) AS j
            GROUP BY j.value
            ORDER BY count DESC, name ASC
            """
        ).fetchall()

    return TagListResponse(
        tags=[TagItem(name=str(row["name"]), count=int(row["count"])) for row in rows]
    )
