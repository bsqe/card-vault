from __future__ import annotations

import json
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.db import db_session, utc_now_iso
from app.security import decrypt_secret, encrypt_secret, require_auth
from app.validators import escape_like, load_tags_json, normalize_url, parse_tags

router = APIRouter(
    prefix="/api/credentials",
    tags=["credentials"],
    dependencies=[Depends(require_auth)],
)

DEFAULT_CATEGORY = "账号密码"


class CredentialIn(BaseModel):
    title: str
    category: str = DEFAULT_CATEGORY
    account: str = ""
    secret: str = ""
    extra: str = ""
    url: str = ""
    tags: list[str] | str = Field(default_factory=list)
    notes: str = ""


class CredentialUpdateIn(CredentialIn):
    clear_secret: bool = False
    clear_extra: bool = False


class CredentialOut(BaseModel):
    id: int
    title: str
    category: str
    account: str
    has_secret: bool
    has_extra: bool
    url: str
    tags: list[str]
    notes: str
    created_at: str
    updated_at: str


class CredentialListResponse(BaseModel):
    items: list[CredentialOut]
    total: int


class RevealCredentialResponse(BaseModel):
    id: int
    secret: str
    extra: str


class DeleteCredentialResponse(BaseModel):
    deleted: bool
    id: int


class CountItem(BaseModel):
    name: str
    count: int


class CredentialMetaResponse(BaseModel):
    categories: list[CountItem]
    tags: list[CountItem]


def _validate_credential_fields(payload: CredentialIn) -> tuple[str, str, str, str, str, str, list[str], str]:
    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="条目名称不能为空",
        )
    if len(clean_title) > 120:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="条目名称不能超过 120 个字符",
        )

    clean_category = payload.category.strip() or DEFAULT_CATEGORY
    if len(clean_category) > 32:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="分类名称不能超过 32 个字符",
        )

    clean_account = payload.account.strip()
    if len(clean_account) > 200:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="账号长度不能超过 200 个字符",
        )

    if len(payload.secret) > 2000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="密码/密钥长度不能超过 2000 个字符",
        )
    if len(payload.extra) > 5000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="加密附加信息不能超过 5000 个字符",
        )

    clean_url = normalize_url(payload.url)
    clean_tags = parse_tags(payload.tags)

    clean_notes = payload.notes.strip()
    if len(clean_notes) > 5000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="备注长度不能超过 5000 个字符",
        )

    return (
        clean_title,
        clean_category,
        clean_account,
        payload.secret,
        payload.extra,
        clean_url,
        clean_tags,
        clean_notes,
    )


def _row_to_out(row: sqlite3.Row) -> CredentialOut:
    return CredentialOut(
        id=row["id"],
        title=row["title"],
        category=row["category"] or DEFAULT_CATEGORY,
        account=row["account"] or "",
        has_secret=bool(row["secret_enc"]),
        has_extra=bool(row["extra_enc"]),
        url=row["url"] or "",
        tags=load_tags_json(row["tags"]),
        notes=row["notes"] or "",
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


@router.get("", response_model=CredentialListResponse)
def list_credentials(
    request: Request,
    response: Response,
    q: str = Query(default="", max_length=200),
    category: str = Query(default="", max_length=64),
    tag: str = Query(default="", max_length=64),
) -> CredentialListResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings

    clauses: list[str] = []
    params: list[object] = []

    keyword = q.strip()
    if keyword:
        pattern = f"%{escape_like(keyword)}%"
        clauses.append(
            "(title LIKE ? ESCAPE '\\' OR account LIKE ? ESCAPE '\\' "
            "OR notes LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')"
        )
        params.extend([pattern, pattern, pattern, pattern, pattern])

    clean_cat = category.strip()
    if clean_cat:
        clauses.append("category = ?")
        params.append(clean_cat)

    clean_tag = tag.strip()
    if clean_tag:
        clauses.append(
            "EXISTS (SELECT 1 FROM json_each(credentials.tags) WHERE json_each.value = ?)"
        )
        params.append(clean_tag)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, title, category, account, secret_enc, extra_enc, url, tags, notes, created_at, updated_at
        FROM credentials
        {where_sql}
        ORDER BY updated_at DESC, id DESC
    """

    with db_session(settings.db_path) as conn:
        rows = conn.execute(sql, params).fetchall()

    items = [_row_to_out(row) for row in rows]
    return CredentialListResponse(items=items, total=len(items))


@router.get("/meta", response_model=CredentialMetaResponse)
def get_credentials_meta(request: Request, response: Response) -> CredentialMetaResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings

    with db_session(settings.db_path) as conn:
        cat_rows = conn.execute(
            """
            SELECT category AS name, COUNT(*) AS count
            FROM credentials
            GROUP BY category
            ORDER BY count DESC, name ASC
            """
        ).fetchall()
        tag_rows = conn.execute(
            """
            SELECT j.value AS name, COUNT(*) AS count
            FROM credentials, json_each(credentials.tags) AS j
            GROUP BY j.value
            ORDER BY count DESC, name ASC
            """
        ).fetchall()

    return CredentialMetaResponse(
        categories=[CountItem(name=str(r["name"]), count=int(r["count"])) for r in cat_rows],
        tags=[CountItem(name=str(r["name"]), count=int(r["count"])) for r in tag_rows],
    )


@router.post("", response_model=CredentialOut, status_code=status.HTTP_201_CREATED)
def create_credential(payload: CredentialIn, request: Request) -> CredentialOut:
    settings = request.app.state.settings
    fernet = request.app.state.fernet

    (
        clean_title,
        clean_category,
        clean_account,
        raw_secret,
        raw_extra,
        clean_url,
        clean_tags,
        clean_notes,
    ) = _validate_credential_fields(payload)

    secret_enc = encrypt_secret(fernet, raw_secret)
    extra_enc = encrypt_secret(fernet, raw_extra)
    now_iso = utc_now_iso()

    with db_session(settings.db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO credentials (
                title, category, account, secret_enc, extra_enc, url, tags, notes, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_title,
                clean_category,
                clean_account,
                secret_enc,
                extra_enc,
                clean_url,
                json.dumps(clean_tags, ensure_ascii=False),
                clean_notes,
                now_iso,
                now_iso,
            ),
        )
        row = conn.execute(
            """
            SELECT id, title, category, account, secret_enc, extra_enc, url, tags, notes, created_at, updated_at
            FROM credentials
            WHERE id = ?
            """,
            (cursor.lastrowid,),
        ).fetchone()

    assert row is not None
    return _row_to_out(row)


@router.put("/{credential_id}", response_model=CredentialOut)
def update_credential(
    credential_id: int,
    payload: CredentialUpdateIn,
    request: Request,
) -> CredentialOut:
    settings = request.app.state.settings
    fernet = request.app.state.fernet

    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            "SELECT id, secret_enc, extra_enc FROM credentials WHERE id = ?",
            (credential_id,),
        ).fetchone()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账密条目不存在")

    (
        clean_title,
        clean_category,
        clean_account,
        raw_secret,
        raw_extra,
        clean_url,
        clean_tags,
        clean_notes,
    ) = _validate_credential_fields(payload)

    if raw_secret != "":
        next_secret_enc = encrypt_secret(fernet, raw_secret)
    elif payload.clear_secret:
        next_secret_enc = ""
    else:
        next_secret_enc = existing["secret_enc"]

    if raw_extra != "":
        next_extra_enc = encrypt_secret(fernet, raw_extra)
    elif payload.clear_extra:
        next_extra_enc = ""
    else:
        next_extra_enc = existing["extra_enc"]

    now_iso = utc_now_iso()
    with db_session(settings.db_path) as conn:
        conn.execute(
            """
            UPDATE credentials
            SET title = ?, category = ?, account = ?, secret_enc = ?, extra_enc = ?,
                url = ?, tags = ?, notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                clean_title,
                clean_category,
                clean_account,
                next_secret_enc,
                next_extra_enc,
                clean_url,
                json.dumps(clean_tags, ensure_ascii=False),
                clean_notes,
                now_iso,
                credential_id,
            ),
        )
        row = conn.execute(
            """
            SELECT id, title, category, account, secret_enc, extra_enc, url, tags, notes, created_at, updated_at
            FROM credentials
            WHERE id = ?
            """,
            (credential_id,),
        ).fetchone()

    assert row is not None
    return _row_to_out(row)


@router.delete("/{credential_id}", response_model=DeleteCredentialResponse)
def delete_credential(credential_id: int, request: Request) -> DeleteCredentialResponse:
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        cursor = conn.execute("DELETE FROM credentials WHERE id = ?", (credential_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账密条目不存在")
    return DeleteCredentialResponse(deleted=True, id=credential_id)


@router.post("/{credential_id}/reveal", response_model=RevealCredentialResponse)
def reveal_credential(
    credential_id: int,
    request: Request,
    response: Response,
) -> RevealCredentialResponse:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"

    settings = request.app.state.settings
    fernet = request.app.state.fernet

    with db_session(settings.db_path) as conn:
        row = conn.execute(
            "SELECT id, secret_enc, extra_enc FROM credentials WHERE id = ?",
            (credential_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账密条目不存在")

    return RevealCredentialResponse(
        id=credential_id,
        secret=decrypt_secret(fernet, row["secret_enc"] or ""),
        extra=decrypt_secret(fernet, row["extra_enc"] or ""),
    )
