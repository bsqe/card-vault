from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.db import db_session, utc_now, utc_now_iso
from app.security import require_auth
from app.services.notifier import get_notify_status, send_test_notification
from app.validators import escape_like, load_tags_json, parse_tags

router = APIRouter(
    prefix="/api/plans",
    tags=["plans"],
    dependencies=[Depends(require_auth)],
)

ALLOWED_PRIORITIES = {"low", "medium", "high"}
ALLOWED_STATUS_FILTERS = {"active", "due", "done", "all"}


class PlanIn(BaseModel):
    title: str
    description: str = ""
    tags: list[str] | str = Field(default_factory=list)
    priority: str = "medium"
    remind_at: str | None = None
    remind_in_days: int | None = None
    repeat_days: int = 0


class PlanCompleteRequest(BaseModel):
    stop_repeat: bool = False


class PlanSnoozeRequest(BaseModel):
    days: int = Field(default=1, ge=1, le=3650)


class PlanOut(BaseModel):
    id: int
    title: str
    description: str
    tags: list[str]
    priority: str
    remind_at: str
    repeat_days: int
    status: str
    notified_at: str
    completed_at: str
    created_at: str
    updated_at: str


class PlanListResponse(BaseModel):
    items: list[PlanOut]
    total: int


class PlanActionResponse(BaseModel):
    plan: PlanOut
    cycled: bool = False


class PlanSummaryResponse(BaseModel):
    overdue_count: int
    today_count: int
    due_badge_count: int
    soon_count: int
    active_count: int
    done_count: int
    notify_configured: bool
    notify_provider: str
    notify_provider_label: str


class DeletePlanResponse(BaseModel):
    deleted: bool
    id: int


class PlanTagItem(BaseModel):
    name: str
    count: int


class PlanTagListResponse(BaseModel):
    tags: list[PlanTagItem]


class TestNotifyResponse(BaseModel):
    ok: bool
    message: str


def _parse_utc_iso(raw: str) -> datetime:
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="提醒时间格式无效，请使用 ISO-8601 格式",
        ) from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0)


def _validate_plan_payload(payload: PlanIn) -> tuple[str, str, list[str], str, str, int]:
    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="计划标题不能为空",
        )
    if len(clean_title) > 150:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="计划标题不能超过 150 个字符",
        )

    clean_desc = payload.description.strip()
    if len(clean_desc) > 5000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="计划备注不能超过 5000 个字符",
        )

    clean_tags = parse_tags(payload.tags)

    clean_priority = payload.priority.strip().lower() or "medium"
    if clean_priority not in ALLOWED_PRIORITIES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="优先级仅支持 low、medium、high",
        )

    if payload.repeat_days < 0 or payload.repeat_days > 3650:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="循环提醒天数必须在 0 到 3650 之间（0 表示仅提醒一次）",
        )

    if payload.remind_at and payload.remind_at.strip():
        remind_dt = _parse_utc_iso(payload.remind_at)
    elif payload.remind_in_days is not None:
        if payload.remind_in_days < 0 or payload.remind_in_days > 3650:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="提醒天数必须在 0 到 3650 之间",
            )
        remind_dt = utc_now() + timedelta(days=payload.remind_in_days)
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="请设置提醒时间或提醒天数",
        )

    return (
        clean_title,
        clean_desc,
        clean_tags,
        clean_priority,
        remind_dt.isoformat(),
        payload.repeat_days,
    )


def _row_to_plan_out(row: sqlite3.Row) -> PlanOut:
    return PlanOut(
        id=row["id"],
        title=row["title"],
        description=row["description"] or "",
        tags=load_tags_json(row["tags"]),
        priority=row["priority"] or "medium",
        remind_at=row["remind_at"],
        repeat_days=int(row["repeat_days"] or 0),
        status=row["status"] or "active",
        notified_at=row["notified_at"] or "",
        completed_at=row["completed_at"] or "",
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _local_end_of_today_utc(tz_offset_hours: int) -> datetime:
    local_tz = timezone(timedelta(hours=tz_offset_hours))
    local_now = utc_now().astimezone(local_tz)
    local_end = local_now.replace(hour=23, minute=59, second=59, microsecond=0)
    return local_end.astimezone(timezone.utc)


@router.get("/summary", response_model=PlanSummaryResponse)
def get_plans_summary(request: Request, response: Response) -> PlanSummaryResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings
    now = utc_now()
    today_end_utc = _local_end_of_today_utc(settings.notify_tz_offset_hours)
    soon_end_utc = now + timedelta(days=7)

    overdue_count = 0
    today_count = 0
    soon_count = 0
    active_count = 0
    done_count = 0

    with db_session(settings.db_path) as conn:
        rows = conn.execute("SELECT status, remind_at FROM plans").fetchall()

    for row in rows:
        if row["status"] == "done":
            done_count += 1
            continue
        active_count += 1
        try:
            remind_dt = _parse_utc_iso(row["remind_at"])
        except HTTPException:
            continue
        if remind_dt <= now:
            overdue_count += 1
        elif remind_dt <= today_end_utc:
            today_count += 1
        elif remind_dt <= soon_end_utc:
            soon_count += 1

    notify_info = get_notify_status(settings)
    return PlanSummaryResponse(
        overdue_count=overdue_count,
        today_count=today_count,
        due_badge_count=overdue_count + today_count,
        soon_count=soon_count,
        active_count=active_count,
        done_count=done_count,
        notify_configured=bool(notify_info["configured"]),
        notify_provider=str(notify_info["provider"]),
        notify_provider_label=str(notify_info["provider_label"]),
    )


@router.get("/tags", response_model=PlanTagListResponse)
def list_plan_tags(request: Request, response: Response) -> PlanTagListResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        rows = conn.execute(
            """
            SELECT j.value AS name, COUNT(*) AS count
            FROM plans, json_each(plans.tags) AS j
            GROUP BY j.value
            ORDER BY count DESC, name ASC
            """
        ).fetchall()
    return PlanTagListResponse(
        tags=[PlanTagItem(name=str(r["name"]), count=int(r["count"])) for r in rows]
    )


@router.get("", response_model=PlanListResponse)
def list_plans(
    request: Request,
    response: Response,
    status_filter: str = Query(default="active", alias="status", max_length=16),
    q: str = Query(default="", max_length=200),
    tag: str = Query(default="", max_length=64),
) -> PlanListResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings

    clean_status = status_filter.strip().lower() or "active"
    if clean_status not in ALLOWED_STATUS_FILTERS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="状态筛选仅支持 active、due、done、all",
        )

    clauses: list[str] = []
    params: list[object] = []

    if clean_status == "active":
        clauses.append("status = 'active'")
    elif clean_status == "done":
        clauses.append("status = 'done'")
    elif clean_status == "due":
        today_end_iso = _local_end_of_today_utc(settings.notify_tz_offset_hours).isoformat()
        clauses.append("status = 'active' AND remind_at <= ?")
        params.append(today_end_iso)

    keyword = q.strip()
    if keyword:
        pattern = f"%{escape_like(keyword)}%"
        clauses.append("(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')")
        params.extend([pattern, pattern])

    clean_tag = tag.strip()
    if clean_tag:
        clauses.append(
            "EXISTS (SELECT 1 FROM json_each(plans.tags) WHERE json_each.value = ?)"
        )
        params.append(clean_tag)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    order_sql = (
        "ORDER BY completed_at DESC, id DESC"
        if clean_status == "done"
        else "ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END ASC, remind_at ASC, id DESC"
    )
    sql = f"""
        SELECT id, title, description, tags, priority, remind_at, repeat_days,
               status, notified_at, completed_at, created_at, updated_at
        FROM plans
        {where_sql}
        {order_sql}
    """

    with db_session(settings.db_path) as conn:
        rows = conn.execute(sql, params).fetchall()

    items = [_row_to_plan_out(row) for row in rows]
    return PlanListResponse(items=items, total=len(items))


@router.post("", response_model=PlanOut, status_code=status.HTTP_201_CREATED)
def create_plan(payload: PlanIn, request: Request) -> PlanOut:
    settings = request.app.state.settings
    clean_title, clean_desc, clean_tags, clean_priority, remind_at_iso, repeat_days = (
        _validate_plan_payload(payload)
    )
    now_iso = utc_now_iso()

    with db_session(settings.db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO plans (
                title, description, tags, priority, remind_at, repeat_days,
                status, notified_at, completed_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, 'active', '', '', ?, ?)
            """,
            (
                clean_title,
                clean_desc,
                json.dumps(clean_tags, ensure_ascii=False),
                clean_priority,
                remind_at_iso,
                repeat_days,
                now_iso,
                now_iso,
            ),
        )
        row = conn.execute(
            """
            SELECT id, title, description, tags, priority, remind_at, repeat_days,
                   status, notified_at, completed_at, created_at, updated_at
            FROM plans
            WHERE id = ?
            """,
            (cursor.lastrowid,),
        ).fetchone()

    assert row is not None
    return _row_to_plan_out(row)


@router.put("/{plan_id}", response_model=PlanOut)
def update_plan(plan_id: int, payload: PlanIn, request: Request) -> PlanOut:
    settings = request.app.state.settings

    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            "SELECT id, remind_at, notified_at FROM plans WHERE id = ?",
            (plan_id,),
        ).fetchone()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="计划不存在")

    clean_title, clean_desc, clean_tags, clean_priority, remind_at_iso, repeat_days = (
        _validate_plan_payload(payload)
    )
    # Reset notified_at if reminder time changed so the new reminder fires cleanly.
    next_notified_at = "" if remind_at_iso != existing["remind_at"] else (existing["notified_at"] or "")
    now_iso = utc_now_iso()

    with db_session(settings.db_path) as conn:
        conn.execute(
            """
            UPDATE plans
            SET title = ?, description = ?, tags = ?, priority = ?,
                remind_at = ?, repeat_days = ?, notified_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                clean_title,
                clean_desc,
                json.dumps(clean_tags, ensure_ascii=False),
                clean_priority,
                remind_at_iso,
                repeat_days,
                next_notified_at,
                now_iso,
                plan_id,
            ),
        )
        row = conn.execute(
            """
            SELECT id, title, description, tags, priority, remind_at, repeat_days,
                   status, notified_at, completed_at, created_at, updated_at
            FROM plans
            WHERE id = ?
            """,
            (plan_id,),
        ).fetchone()

    assert row is not None
    return _row_to_plan_out(row)


@router.post("/{plan_id}/complete", response_model=PlanActionResponse)
def complete_plan(
    plan_id: int,
    request: Request,
    payload: PlanCompleteRequest | None = None,
) -> PlanActionResponse:
    settings = request.app.state.settings
    stop_repeat = bool(payload.stop_repeat) if payload else False

    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            """
            SELECT id, status, remind_at, repeat_days
            FROM plans
            WHERE id = ?
            """,
            (plan_id,),
        ).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="计划不存在")

        now = utc_now()
        now_iso = now.isoformat()
        repeat_days = int(existing["repeat_days"] or 0)
        cycled = False

        if existing["status"] == "done":
            # Re-open completed plan
            conn.execute(
                """
                UPDATE plans
                SET status = 'active', completed_at = '', notified_at = '', updated_at = ?
                WHERE id = ?
                """,
                (now_iso, plan_id),
            )
        elif repeat_days > 0 and not stop_repeat:
            # Recurring plan: advance remind_at by repeat_days while keeping local clock time
            orig_dt = _parse_utc_iso(existing["remind_at"])
            local_tz = timezone(timedelta(hours=settings.notify_tz_offset_hours))
            orig_local = orig_dt.astimezone(local_tz)
            base_local = max(now.astimezone(local_tz), orig_local)
            next_local = (base_local + timedelta(days=repeat_days)).replace(
                hour=orig_local.hour,
                minute=orig_local.minute,
                second=0,
                microsecond=0,
            )
            if next_local <= now.astimezone(local_tz):
                next_local = next_local + timedelta(days=repeat_days)
            next_remind_iso = next_local.astimezone(timezone.utc).isoformat()
            cycled = True
            conn.execute(
                """
                UPDATE plans
                SET status = 'active', remind_at = ?, notified_at = '',
                    completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (next_remind_iso, now_iso, now_iso, plan_id),
            )
        else:
            conn.execute(
                """
                UPDATE plans
                SET status = 'done', completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (now_iso, now_iso, plan_id),
            )

        row = conn.execute(
            """
            SELECT id, title, description, tags, priority, remind_at, repeat_days,
                   status, notified_at, completed_at, created_at, updated_at
            FROM plans
            WHERE id = ?
            """,
            (plan_id,),
        ).fetchone()

    assert row is not None
    return PlanActionResponse(plan=_row_to_plan_out(row), cycled=cycled)


@router.post("/{plan_id}/snooze", response_model=PlanActionResponse)
def snooze_plan(
    plan_id: int,
    payload: PlanSnoozeRequest,
    request: Request,
) -> PlanActionResponse:
    settings = request.app.state.settings

    with db_session(settings.db_path) as conn:
        existing = conn.execute(
            "SELECT id, remind_at FROM plans WHERE id = ?",
            (plan_id,),
        ).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="计划不存在")

        now = utc_now()
        orig_dt = _parse_utc_iso(existing["remind_at"])
        base = max(now, orig_dt)
        next_remind_iso = (base + timedelta(days=payload.days)).isoformat()
        now_iso = now.isoformat()

        conn.execute(
            """
            UPDATE plans
            SET status = 'active', remind_at = ?, notified_at = '', updated_at = ?
            WHERE id = ?
            """,
            (next_remind_iso, now_iso, plan_id),
        )
        row = conn.execute(
            """
            SELECT id, title, description, tags, priority, remind_at, repeat_days,
                   status, notified_at, completed_at, created_at, updated_at
            FROM plans
            WHERE id = ?
            """,
            (plan_id,),
        ).fetchone()

    assert row is not None
    return PlanActionResponse(plan=_row_to_plan_out(row), cycled=False)


@router.delete("/{plan_id}", response_model=DeletePlanResponse)
def delete_plan(plan_id: int, request: Request) -> DeletePlanResponse:
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        cursor = conn.execute("DELETE FROM plans WHERE id = ?", (plan_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="计划不存在")
    return DeletePlanResponse(deleted=True, id=plan_id)


@router.post("/test-notify", response_model=TestNotifyResponse)
async def test_notify(request: Request) -> TestNotifyResponse:
    settings = request.app.state.settings
    try:
        provider_label = await send_test_notification(settings)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    return TestNotifyResponse(ok=True, message=f"测试提醒已通过「{provider_label}」发送，请查看微信")
