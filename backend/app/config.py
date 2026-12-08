from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import load_dotenv

from app.security import build_fernet, hash_password, validate_password_hash_format

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_positive_int(value: str | None, default: int) -> int:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = int(value.strip())
    except ValueError:
        return default
    return max(1, parsed)


def _parse_int_range(value: str | None, default: int, *, min_val: int, max_val: int) -> int:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = int(value.strip())
    except ValueError:
        return default
    return max(min_val, min(max_val, parsed))


@dataclass(frozen=True)
class Settings:
    project_root: Path
    data_dir: Path
    db_path: Path
    uploads_dir: Path
    frontend_dist_dir: Path
    master_password_hash: str
    cookie_secure: bool
    session_cookie_name: str
    session_hours: int
    remember_days: int
    max_upload_bytes: int
    max_image_width: int
    webp_quality: int
    notify_provider: str
    notify_token: str
    notify_webhook_url: str
    notify_check_seconds: int
    notify_tz_offset_hours: int


def _strip_wrapping_quotes(value: str) -> str:
    text = value.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in {"'", '"'}:
        return text[1:-1].strip()
    return text


def load_settings() -> tuple[Settings, Fernet]:
    env_file = PROJECT_ROOT / ".env"
    if env_file.is_file():
        load_dotenv(env_file, override=False, encoding="utf-8-sig")

    raw_hash = _strip_wrapping_quotes(os.getenv("MASTER_PASSWORD_HASH", ""))
    raw_plain = os.getenv("MASTER_PASSWORD", "")

    if raw_hash:
        validate_password_hash_format(raw_hash)
        master_password_hash = raw_hash
    elif raw_plain:
        master_password_hash = hash_password(raw_plain)
    else:
        raise RuntimeError(
            "未配置登录主密码：请在 .env 或环境变量中设置 MASTER_PASSWORD_HASH 或 MASTER_PASSWORD。"
        )

    encryption_key = _strip_wrapping_quotes(os.getenv("ENCRYPTION_KEY", ""))
    if not encryption_key:
        raise RuntimeError(
            "未配置 ENCRYPTION_KEY：请运行 `cd backend && python -m app.security gen-key` 生成并配置。"
        )
    fernet = build_fernet(encryption_key)

    custom_data_dir = os.getenv("DATA_DIR", "").strip()
    data_dir = Path(custom_data_dir).resolve() if custom_data_dir else (PROJECT_ROOT / "data")

    settings = Settings(
        project_root=PROJECT_ROOT,
        data_dir=data_dir,
        db_path=data_dir / "app.db",
        uploads_dir=data_dir / "uploads",
        frontend_dist_dir=PROJECT_ROOT / "frontend" / "dist",
        master_password_hash=master_password_hash,
        cookie_secure=_parse_bool(os.getenv("COOKIE_SECURE"), default=False),
        session_cookie_name="vault_session",
        session_hours=_parse_positive_int(os.getenv("SESSION_HOURS"), default=24),
        remember_days=_parse_positive_int(os.getenv("REMEMBER_DAYS"), default=30),
        max_upload_bytes=10 * 1024 * 1024,
        max_image_width=900,
        webp_quality=80,
        notify_provider=_strip_wrapping_quotes(os.getenv("NOTIFY_PROVIDER", "")).lower(),
        notify_token=_strip_wrapping_quotes(os.getenv("NOTIFY_TOKEN", "")),
        notify_webhook_url=_strip_wrapping_quotes(os.getenv("NOTIFY_WEBHOOK_URL", "")),
        notify_check_seconds=_parse_int_range(
            os.getenv("NOTIFY_CHECK_SECONDS"), 300, min_val=15, max_val=3600
        ),
        notify_tz_offset_hours=_parse_int_range(
            os.getenv("NOTIFY_TZ_OFFSET_HOURS"), 8, min_val=-12, max_val=14
        ),
    )
    return settings, fernet
