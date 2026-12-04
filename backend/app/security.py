from __future__ import annotations

import base64
import getpass
import hashlib
import hmac
import secrets
import sqlite3
import sys
import time
from collections import deque
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request, status

from app.db import db_session, utc_now, utc_now_iso

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SCRYPT_MAXMEM = 64 * 1024 * 1024


def _b64encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii")


def _b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text.encode("ascii"))


def hash_password(password: str) -> str:
    if not password:
        raise ValueError("主密码不能为空")
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        maxmem=SCRYPT_MAXMEM,
        dklen=SCRYPT_DKLEN,
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64encode(salt)}${_b64encode(dk)}"


def validate_password_hash_format(encoded_hash: str) -> tuple[int, int, int, bytes, bytes]:
    parts = encoded_hash.strip().split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        raise ValueError(
            "MASTER_PASSWORD_HASH 格式无效，期望为 scrypt$n$r$p$salt$digest，"
            "请运行 `python -m app.security hash-password` 生成"
        )
    try:
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = _b64decode(parts[4])
        digest = _b64decode(parts[5])
    except Exception as exc:
        raise ValueError("MASTER_PASSWORD_HASH 解析失败，请重新生成") from exc

    if n < 1024 or (n & (n - 1)) != 0 or r < 1 or p < 1 or len(salt) < 8 or len(digest) < 16:
        raise ValueError("MASTER_PASSWORD_HASH 参数不合法，请重新生成")
    if 128 * n * r * 2 > SCRYPT_MAXMEM:
        raise ValueError("MASTER_PASSWORD_HASH 的 scrypt 内存开销过大，请使用默认参数重新生成")
    return n, r, p, salt, digest


def verify_password(password: str, encoded_hash: str) -> bool:
    if not password or not encoded_hash:
        return False
    try:
        n, r, p, salt, expected = validate_password_hash_format(encoded_hash)
    except ValueError:
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=n,
        r=r,
        p=p,
        maxmem=SCRYPT_MAXMEM,
        dklen=len(expected),
    )
    return hmac.compare_digest(derived, expected)


def generate_encryption_key() -> str:
    return Fernet.generate_key().decode("ascii")


def build_fernet(encryption_key: str) -> Fernet:
    try:
        return Fernet(encryption_key.strip().encode("ascii"))
    except Exception as exc:
        raise RuntimeError(
            "ENCRYPTION_KEY 无效。请运行 `cd backend && python -m app.security gen-key` 生成合法密钥。"
        ) from exc


def encrypt_secret(fernet: Fernet, plaintext: str) -> str:
    if plaintext == "":
        return ""
    return fernet.encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_secret(fernet: Fernet, ciphertext: str) -> str:
    if ciphertext == "":
        return ""
    try:
        return fernet.decrypt(ciphertext.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="密码解密失败，请检查 ENCRYPTION_KEY 是否与加密时一致",
        ) from exc


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_session(
    conn: sqlite3.Connection,
    *,
    remember_me: bool,
    session_hours: int,
    remember_days: int,
) -> tuple[str, int]:
    now = utc_now()
    now_iso = now.isoformat()
    conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_iso,))

    delta = timedelta(days=remember_days) if remember_me else timedelta(hours=session_hours)
    expires_at = (now + delta).isoformat()
    max_age = int(delta.total_seconds())

    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    conn.execute(
        """
        INSERT INTO sessions (token_hash, remember_me, expires_at, created_at)
        VALUES (?, ?, ?, ?)
        """,
        (token_hash, 1 if remember_me else 0, expires_at, now_iso),
    )
    return raw_token, max_age


def is_session_valid(conn: sqlite3.Connection, raw_token: str | None) -> bool:
    if not raw_token:
        return False
    token_hash = hash_session_token(raw_token)
    row = conn.execute(
        "SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ? LIMIT 1",
        (token_hash, utc_now_iso()),
    ).fetchone()
    return row is not None


def delete_session(conn: sqlite3.Connection, raw_token: str | None) -> None:
    if not raw_token:
        return
    token_hash = hash_session_token(raw_token)
    conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


class LoginRateLimiter:
    """In-memory sliding-window limiter to mitigate master-password brute force."""

    def __init__(
        self,
        *,
        window_seconds: int = 300,
        max_ip_failures: int = 8,
        max_global_failures: int = 20,
    ) -> None:
        self.window_seconds = window_seconds
        self.max_ip_failures = max_ip_failures
        self.max_global_failures = max_global_failures
        self._ip_failures: dict[str, deque[float]] = {}
        self._global_failures: deque[float] = deque()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def is_blocked(self, client_ip: str) -> bool:
        now = time.monotonic()
        self._prune(self._global_failures, now)
        if len(self._global_failures) >= self.max_global_failures:
            return True
        bucket = self._ip_failures.get(client_ip)
        if bucket is not None:
            self._prune(bucket, now)
            if not bucket:
                self._ip_failures.pop(client_ip, None)
            elif len(bucket) >= self.max_ip_failures:
                return True
        return False

    def record_failure(self, client_ip: str) -> None:
        now = time.monotonic()
        self._prune(self._global_failures, now)
        self._global_failures.append(now)

        if len(self._ip_failures) > 500:
            stale = [
                ip for ip, b in self._ip_failures.items()
                if (self._prune(b, now) or not b)
            ]
            for ip in stale:
                self._ip_failures.pop(ip, None)

        bucket = self._ip_failures.setdefault(client_ip, deque())
        self._prune(bucket, now)
        bucket.append(now)

    def reset_ip(self, client_ip: str) -> None:
        self._ip_failures.pop(client_ip, None)


def require_auth(request: Request) -> None:
    settings = request.app.state.settings
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="未登录或登录已过期",
        )
    with db_session(settings.db_path) as conn:
        valid = is_session_valid(conn, raw_token)
    if not valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="未登录或登录已过期",
        )


def _cli() -> None:
    if len(sys.argv) < 2 or sys.argv[1] not in {"gen-key", "hash-password"}:
        print("用法:")
        print("  python -m app.security gen-key          # 生成 ENCRYPTION_KEY")
        print("  python -m app.security hash-password    # 生成 MASTER_PASSWORD_HASH")
        sys.exit(1)

    cmd = sys.argv[1]
    if cmd == "gen-key":
        print(generate_encryption_key())
        return

    if len(sys.argv) >= 3 and sys.argv[2] == "--stdin":
        pw = sys.stdin.read().rstrip("\r\n")
    elif len(sys.argv) >= 3:
        pw = sys.argv[2]
    else:
        pw = getpass.getpass("请输入主密码: ")
        pw_confirm = getpass.getpass("请再次输入主密码: ")
        if pw != pw_confirm:
            print("错误: 两次输入的密码不一致", file=sys.stderr)
            sys.exit(1)
    if not pw:
        print("错误: 主密码不能为空", file=sys.stderr)
        sys.exit(1)
    print(hash_password(pw))


if __name__ == "__main__":
    _cli()
