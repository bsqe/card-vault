from __future__ import annotations

import asyncio
import json
import logging
import re
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from app.config import Settings
from app.db import db_session, utc_now_iso

logger = logging.getLogger("card_vault.notifier")

SUPPORTED_PROVIDERS = {"pushplus", "serverchan", "wecom", "webhook"}

PROVIDER_LABELS = {
    "pushplus": "PushPlus 微信推送",
    "serverchan": "Server酱 微信推送",
    "wecom": "企业微信机器人",
    "webhook": "自定义 Webhook",
}

PRIORITY_LABELS = {
    "high": "高",
    "medium": "中",
    "low": "低",
}


def is_notify_configured(settings: Settings) -> bool:
    provider = settings.notify_provider
    if provider not in SUPPORTED_PROVIDERS:
        return False
    if provider == "pushplus":
        return bool(settings.notify_token)
    if provider == "serverchan":
        return bool(settings.notify_token or settings.notify_webhook_url)
    return bool(settings.notify_webhook_url)


def get_notify_status(settings: Settings) -> dict[str, object]:
    configured = is_notify_configured(settings)
    provider = settings.notify_provider if configured else ""
    return {
        "configured": configured,
        "provider": provider,
        "provider_label": PROVIDER_LABELS.get(provider, "未配置（仅站内提醒）"),
    }


def _format_local_time(iso_str: str, tz_offset_hours: int) -> str:
    try:
        dt = datetime.fromisoformat(iso_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        local_tz = timezone(timedelta(hours=tz_offset_hours))
        return dt.astimezone(local_tz).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return iso_str


def _resolve_serverchan_url(settings: Settings) -> str:
    if settings.notify_webhook_url:
        return settings.notify_webhook_url
    token = settings.notify_token
    match = re.match(r"^sctp(\d+)t", token)
    if match:
        return f"https://{match.group(1)}.push.ftqq.com/{token}.send"
    return f"https://sctapi.ftqq.com/{token}.send"


def _post_json(url: str, payload: dict[str, object], timeout: int = 10) -> tuple[int, str]:
    if not (url.startswith("https://") or url.startswith("http://")):
        raise RuntimeError("推送目标地址必须以 http:// 或 https:// 开头")

    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "CardVault-Notifier/2.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"推送接口返回 HTTP {exc.code}: {body[:200]}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"无法连接推送服务: {exc.reason}") from exc


def send_notification_sync(settings: Settings, title: str, content: str) -> None:
    if not is_notify_configured(settings):
        raise RuntimeError("未配置微信/外部推送参数（请在 .env 中配置 NOTIFY_PROVIDER 与对应密钥或 Webhook）")

    provider = settings.notify_provider
    if provider == "pushplus":
        status_code, body = _post_json(
            "https://www.pushplus.plus/send",
            {
                "token": settings.notify_token,
                "title": title,
                "content": content,
                "template": "txt",
            },
        )
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        if status_code >= 300 or (isinstance(parsed, dict) and parsed.get("code") not in (200, None)):
            raise RuntimeError(f"PushPlus 推送失败: {parsed.get('msg') or body[:200]}")
        return

    if provider == "serverchan":
        url = _resolve_serverchan_url(settings)
        status_code, body = _post_json(url, {"title": title, "desp": content})
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        if status_code >= 300 or (isinstance(parsed, dict) and parsed.get("code") not in (0, None)):
            raise RuntimeError(f"Server酱 推送失败: {parsed.get('message') or body[:200]}")
        return

    if provider == "wecom":
        status_code, body = _post_json(
            settings.notify_webhook_url,
            {
                "msgtype": "text",
                "text": {"content": f"{title}\n\n{content}"},
            },
        )
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        if status_code >= 300 or (isinstance(parsed, dict) and parsed.get("errcode") not in (0, None)):
            raise RuntimeError(f"企业微信推送失败: {parsed.get('errmsg') or body[:200]}")
        return

    if provider == "webhook":
        status_code, body = _post_json(
            settings.notify_webhook_url,
            {"title": title, "content": content},
        )
        if status_code >= 300:
            raise RuntimeError(f"Webhook 推送失败 (HTTP {status_code}): {body[:200]}")
        return

    raise RuntimeError(f"不支持的推送通道: {provider}")


async def send_test_notification(settings: Settings) -> str:
    now_local = _format_local_time(utc_now_iso(), settings.notify_tz_offset_hours)
    title = "站卡密盒 · 微信提醒测试成功"
    content = (
        f"你的站卡密盒计划提醒通道已连通！\n"
        f"推送方式：{PROVIDER_LABELS.get(settings.notify_provider, settings.notify_provider)}\n"
        f"发送时间：{now_local}"
    )
    await asyncio.to_thread(send_notification_sync, settings, title, content)
    return PROVIDER_LABELS.get(settings.notify_provider, settings.notify_provider)


def check_and_notify_due_plans_sync(settings: Settings) -> int:
    if not is_notify_configured(settings):
        return 0

    now_iso = utc_now_iso()
    with db_session(settings.db_path) as conn:
        due_rows = conn.execute(
            """
            SELECT id, title, description, priority, remind_at, repeat_days
            FROM plans
            WHERE status = 'active' AND notified_at = '' AND remind_at <= ?
            ORDER BY remind_at ASC, id ASC
            LIMIT 20
            """,
            (now_iso,),
        ).fetchall()

    if not due_rows:
        return 0

    if len(due_rows) == 1:
        row = due_rows[0]
        title = f"⏰ 计划提醒：{row['title']}"
        lines = [
            f"目标：{row['title']}",
            f"优先级：{PRIORITY_LABELS.get(row['priority'], '中')}",
            f"提醒时间：{_format_local_time(row['remind_at'], settings.notify_tz_offset_hours)}",
        ]
        if int(row["repeat_days"]) > 0:
            lines.append(f"循环周期：每 {row['repeat_days']} 天")
        if row["description"]:
            lines.append(f"备注：{row['description']}")
        content = "\n".join(lines)
    else:
        title = f"⏰ 站卡密盒：你有 {len(due_rows)} 条计划已到期"
        lines = []
        for idx, row in enumerate(due_rows, start=1):
            local_time = _format_local_time(row["remind_at"], settings.notify_tz_offset_hours)
            prio = PRIORITY_LABELS.get(row["priority"], "中")
            repeat_note = f"（每{row['repeat_days']}天循环）" if int(row["repeat_days"]) > 0 else ""
            item_line = f"{idx}. [{prio}] {row['title']}{repeat_note} · {local_time}"
            if row["description"]:
                snippet = str(row["description"]).replace("\n", " ")[:60]
                item_line += f"\n   备注：{snippet}"
            lines.append(item_line)
        content = "\n".join(lines)

    send_notification_sync(settings, title, content)

    notified_ids = [int(row["id"]) for row in due_rows]
    placeholders = ",".join("?" for _ in notified_ids)
    with db_session(settings.db_path) as conn:
        conn.execute(
            f"UPDATE plans SET notified_at = ? WHERE id IN ({placeholders})",
            [now_iso, *notified_ids],
        )
    return len(notified_ids)


async def run_reminder_loop(settings: Settings) -> None:
    # Brief startup delay before first scan
    await asyncio.sleep(min(15, settings.notify_check_seconds))
    while True:
        if is_notify_configured(settings):
            try:
                sent = await asyncio.to_thread(check_and_notify_due_plans_sync, settings)
                if sent > 0:
                    logger.info("Sent reminder notification for %d due plan(s).", sent)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Plan reminder push failed (will retry next cycle): %s", exc)
        await asyncio.sleep(settings.notify_check_seconds)
