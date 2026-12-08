import type {
  AuthStatusResponse,
  CardFormPayload,
  CardListResponse,
  CardRecord,
  RevealPasswordResponse,
  TagListResponse,
} from "../types/card";
import type {
  CredentialFormPayload,
  CredentialListResponse,
  CredentialMetaResponse,
  CredentialRecord,
  RevealCredentialResponse,
} from "../types/credential";
import type {
  PlanActionResponse,
  PlanFormPayload,
  PlanListResponse,
  PlanRecord,
  PlanStatusFilter,
  PlanSummaryResponse,
  PlanTagListResponse,
} from "../types/plan";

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

// =====================================================================
// Independent Encrypted Credentials API
// =====================================================================

export function fetchCredentials(
  q: string,
  category: string,
  tag: string
): Promise<CredentialListResponse> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (category.trim()) params.set("category", category.trim());
  if (tag.trim()) params.set("tag", tag.trim());
  const query = params.toString();
  return requestJson<CredentialListResponse>(
    query ? `/api/credentials?${query}` : "/api/credentials",
    { method: "GET" }
  );
}

export function fetchCredentialsMeta(): Promise<CredentialMetaResponse> {
  return requestJson<CredentialMetaResponse>("/api/credentials/meta", { method: "GET" });
}

export function createCredential(payload: CredentialFormPayload): Promise<CredentialRecord> {
  return requestJson<CredentialRecord>("/api/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: payload.title,
      category: payload.category,
      account: payload.account,
      secret: payload.secret,
      extra: payload.extra,
      url: payload.url,
      tags: payload.tags,
      notes: payload.notes,
    }),
  });
}

export function updateCredential(
  credentialId: number,
  payload: CredentialFormPayload
): Promise<CredentialRecord> {
  return requestJson<CredentialRecord>(`/api/credentials/${credentialId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: payload.title,
      category: payload.category,
      account: payload.account,
      secret: payload.secret,
      extra: payload.extra,
      clear_secret: payload.clearSecret,
      clear_extra: payload.clearExtra,
      url: payload.url,
      tags: payload.tags,
      notes: payload.notes,
    }),
  });
}

export function deleteCredential(
  credentialId: number
): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(`/api/credentials/${credentialId}`, {
    method: "DELETE",
  });
}

export function revealCredential(credentialId: number): Promise<RevealCredentialResponse> {
  return requestJson<RevealCredentialResponse>(`/api/credentials/${credentialId}/reveal`, {
    method: "POST",
  });
}

// =====================================================================
// Plans & Reminders API
// =====================================================================

export function fetchPlans(
  status: PlanStatusFilter,
  q: string,
  tag: string
): Promise<PlanListResponse> {
  const params = new URLSearchParams();
  params.set("status", status);
  if (q.trim()) params.set("q", q.trim());
  if (tag.trim()) params.set("tag", tag.trim());
  return requestJson<PlanListResponse>(`/api/plans?${params.toString()}`, { method: "GET" });
}

export function fetchPlansSummary(): Promise<PlanSummaryResponse> {
  return requestJson<PlanSummaryResponse>("/api/plans/summary", { method: "GET" });
}

export function fetchPlanTags(): Promise<PlanTagListResponse> {
  return requestJson<PlanTagListResponse>("/api/plans/tags", { method: "GET" });
}

export function createPlan(payload: PlanFormPayload): Promise<PlanRecord> {
  return requestJson<PlanRecord>("/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: payload.title,
      description: payload.description,
      tags: payload.tags,
      priority: payload.priority,
      remind_at: payload.remindAt,
      repeat_days: payload.repeatDays,
    }),
  });
}

export function updatePlan(planId: number, payload: PlanFormPayload): Promise<PlanRecord> {
  return requestJson<PlanRecord>(`/api/plans/${planId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: payload.title,
      description: payload.description,
      tags: payload.tags,
      priority: payload.priority,
      remind_at: payload.remindAt,
      repeat_days: payload.repeatDays,
    }),
  });
}

export function completePlan(
  planId: number,
  stopRepeat = false
): Promise<PlanActionResponse> {
  return requestJson<PlanActionResponse>(`/api/plans/${planId}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stop_repeat: stopRepeat }),
  });
}

export function snoozePlan(planId: number, days: number): Promise<PlanActionResponse> {
  return requestJson<PlanActionResponse>(`/api/plans/${planId}/snooze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ days }),
  });
}

export function deletePlan(planId: number): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(`/api/plans/${planId}`, {
    method: "DELETE",
  });
}

export function sendTestNotify(): Promise<{ ok: boolean; message: string }> {
  return requestJson<{ ok: boolean; message: string }>("/api/plans/test-notify", {
    method: "POST",
  });
}
