import type {
  AuthStatusResponse,
  CardFormPayload,
  CardListResponse,
  CardRecord,
  RevealPasswordResponse,
  TagListResponse,
} from "../types/card";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

async function parseErrorMessage(resp: Response): Promise<string> {
  try {
    const data = (await resp.json()) as {
      detail?: string | Array<{ msg?: string }>;
    };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const first = data.detail[0];
      if (first && typeof first.msg === "string") {
        return first.msg;
      }
    }
  } catch {
    // Non-JSON error body
  }
  if (resp.status === 413) {
    return "图片体积过大，请控制在 10MB 以内";
  }
  if (resp.status === 401) {
    return "登录已过期，请重新解锁";
  }
  return `请求失败（HTTP ${resp.status}）`;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  options: { triggerUnauthorized?: boolean } = {}
): Promise<T> {
  const { triggerUnauthorized = true } = options;
  const resp = await fetch(path, {
    credentials: "same-origin",
    ...init,
  });

  if (!resp.ok) {
    const message = await parseErrorMessage(resp);
    if (resp.status === 401 && triggerUnauthorized && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(resp.status, message);
  }

  return (await resp.json()) as T;
}

function buildCardFormData(payload: CardFormPayload, isUpdate: boolean): FormData {
  const fd = new FormData();
  fd.append("title", payload.title);
  fd.append("url", payload.url);
  fd.append("username", payload.username);
  fd.append("password", payload.password);
  fd.append("tags", JSON.stringify(payload.tags));
  fd.append("notes", payload.notes);
  if (isUpdate) {
    fd.append("clear_password", payload.clearPassword ? "true" : "false");
    fd.append("remove_cover", payload.removeCover ? "true" : "false");
  }
  if (payload.coverFile) {
    const fileName = payload.coverFile.name || "screenshot.png";
    fd.append("cover", payload.coverFile, fileName);
  }
  return fd;
}

export function getAuthStatus(): Promise<AuthStatusResponse> {
  return requestJson<AuthStatusResponse>("/api/auth/me", { method: "GET" }, { triggerUnauthorized: false });
}

export function login(password: string, rememberMe: boolean): Promise<AuthStatusResponse> {
  return requestJson<AuthStatusResponse>(
    "/api/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, remember_me: rememberMe }),
    },
    { triggerUnauthorized: false }
  );
}

export function logout(): Promise<AuthStatusResponse> {
  return requestJson<AuthStatusResponse>("/api/auth/logout", { method: "POST" }, { triggerUnauthorized: false });
}

export function fetchCards(q: string, tag: string): Promise<CardListResponse> {
  const params = new URLSearchParams();
  if (q.trim()) {
    params.set("q", q.trim());
  }
  if (tag.trim()) {
    params.set("tag", tag.trim());
  }
  const query = params.toString();
  return requestJson<CardListResponse>(query ? `/api/cards?${query}` : "/api/cards", {
    method: "GET",
  });
}

export function fetchTags(): Promise<TagListResponse> {
  return requestJson<TagListResponse>("/api/tags", { method: "GET" });
}

export function createCard(payload: CardFormPayload): Promise<CardRecord> {
  return requestJson<CardRecord>("/api/cards", {
    method: "POST",
    body: buildCardFormData(payload, false),
  });
}

export function updateCard(cardId: number, payload: CardFormPayload): Promise<CardRecord> {
  return requestJson<CardRecord>(`/api/cards/${cardId}`, {
    method: "PUT",
    body: buildCardFormData(payload, true),
  });
}

export function deleteCard(cardId: number): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(`/api/cards/${cardId}`, {
    method: "DELETE",
  });
}

export function revealCardPassword(cardId: number): Promise<RevealPasswordResponse> {
  return requestJson<RevealPasswordResponse>(`/api/cards/${cardId}/reveal`, {
    method: "POST",
  });
}
