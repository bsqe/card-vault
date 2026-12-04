from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel

from app.db import db_session
from app.security import (
    create_session,
    delete_session,
    is_session_valid,
    require_auth,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    password: str
    remember_me: bool = False


class AuthStatusResponse(BaseModel):
    authenticated: bool


@router.get("/me", response_model=AuthStatusResponse)
def auth_status(request: Request, response: Response) -> AuthStatusResponse:
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        return AuthStatusResponse(authenticated=False)
    with db_session(settings.db_path) as conn:
        valid = is_session_valid(conn, raw_token)
    return AuthStatusResponse(authenticated=valid)


@router.post("/login", response_model=AuthStatusResponse)
def login(payload: LoginRequest, request: Request, response: Response) -> AuthStatusResponse:
    settings = request.app.state.settings
    limiter = request.app.state.rate_limiter
    client_ip = request.client.host if request.client else "unknown"

    if limiter.is_blocked(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="密码尝试次数过多，请 5 分钟后再试",
        )

    if not verify_password(payload.password, settings.master_password_hash):
        limiter.record_failure(client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="主密码错误",
        )

    limiter.reset_ip(client_ip)
    old_token = request.cookies.get(settings.session_cookie_name)

    with db_session(settings.db_path) as conn:
        if old_token:
            delete_session(conn, old_token)
        raw_token, max_age = create_session(
            conn,
            remember_me=payload.remember_me,
            session_hours=settings.session_hours,
            remember_days=settings.remember_days,
        )

    cookie_kwargs: dict[str, object] = {
        "key": settings.session_cookie_name,
        "value": raw_token,
        "httponly": True,
        "samesite": "lax",
        "secure": settings.cookie_secure,
        "path": "/",
    }
    if payload.remember_me:
        cookie_kwargs["max_age"] = max_age

    response.set_cookie(**cookie_kwargs)  # type: ignore[arg-type]
    response.headers["Cache-Control"] = "no-store"
    return AuthStatusResponse(authenticated=True)


@router.post("/logout", response_model=AuthStatusResponse, dependencies=[Depends(require_auth)])
def logout(request: Request, response: Response) -> AuthStatusResponse:
    settings = request.app.state.settings
    raw_token = request.cookies.get(settings.session_cookie_name)
    with db_session(settings.db_path) as conn:
        delete_session(conn, raw_token)
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )
    response.headers["Cache-Control"] = "no-store"
    return AuthStatusResponse(authenticated=False)
