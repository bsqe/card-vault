from __future__ import annotations

import json
import re
from urllib.parse import urlsplit

from fastapi import HTTPException, status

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


def clean_tag_list(raw_items: list[str]) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        tag = str(item).strip()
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
            detail="单条记录最多添加 20 个标签",
        )
    return cleaned


def parse_tags(raw_tags: str | list[str]) -> list[str]:
    if isinstance(raw_tags, list):
        return clean_tag_list(raw_tags)

    text = raw_tags.strip()
    if not text:
        return []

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

    return clean_tag_list(raw_items)


def load_tags_json(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        loaded = json.loads(raw)
        if isinstance(loaded, list):
            return [str(t) for t in loaded]
    except json.JSONDecodeError:
        pass
    return []


def escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
