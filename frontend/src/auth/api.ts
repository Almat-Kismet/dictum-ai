export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter = 0,
  ) {
    super(message);
  }
}

export interface CurrentUser {
  user_id: string;
  is_temporary_password: boolean;
}
export interface ChallengeResponse {
  status: "2fa_required";
  pre_auth_token: string;
  expires_in: number;
  resend_after: number;
}
export interface ActiveSession {
  id: string;
  ip_address: string;
  user_agent: string;
  created_at: string;
}
export type VerifyResult =
  | { status: "session_limit_exceeded"; active_sessions: ActiveSession[] }
  | { access_token: string; is_temporary_password: boolean };

export const baseUrl = (import.meta.env.VITE_API_URL || "/api").replace(
  /\/$/,
  "",
);

export async function request<T>(
  path: string,
  init: RequestInit = {},
  validate?: (data: Record<string, unknown>) => boolean,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      credentials: "include",
      cache: "no-store",
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(120_000)])
        : AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError(
      "Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.",
      0,
    );
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data
        ? data.detail
        : undefined;
    const fallback =
      response.status === 429
        ? "Слишком много запросов. Попробуйте позже."
        : response.status >= 500
          ? "Сервис временно недоступен. Попробуйте позже."
          : "Не удалось выполнить запрос. Проверьте введённые данные.";
    throw new ApiError(
      typeof detail === "string" ? detail : fallback,
      response.status,
      Number(response.headers.get("Retry-After")) || 60,
    );
  }
  if (
    !data ||
    typeof data !== "object" ||
    (validate && !validate(data as Record<string, unknown>))
  ) {
    throw new ApiError(
      "Сервер вернул некорректный ответ. Попробуйте позже.",
      502,
    );
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const isChallenge = (data: Record<string, unknown>) =>
  data.status === "2fa_required" &&
  typeof data.pre_auth_token === "string" &&
  data.pre_auth_token.length > 0 &&
  typeof data.expires_in === "number" &&
  data.expires_in > 0 &&
  typeof data.resend_after === "number" &&
  data.resend_after >= 0;
const isUser = (data: Record<string, unknown>) =>
  typeof data.user_id === "string" &&
  typeof data.is_temporary_password === "boolean";
const isVerification = (data: Record<string, unknown>) =>
  (typeof data.access_token === "string" &&
    typeof data.is_temporary_password === "boolean") ||
  (data.status === "session_limit_exceeded" &&
    Array.isArray(data.active_sessions) &&
    data.active_sessions.length > 0 &&
    data.active_sessions.every((session: unknown) => {
      if (!session || typeof session !== "object") return false;
      const item = session as Record<string, unknown>;
      return (
        typeof item.id === "string" &&
        typeof item.ip_address === "string" &&
        typeof item.user_agent === "string" &&
        typeof item.created_at === "string" &&
        Number.isFinite(Date.parse(item.created_at))
      );
    }));

export const api = {
  me: () => request<CurrentUser>("/auth/me", {}, isUser),
  login: (email: string, password: string) =>
    request<ChallengeResponse>(
      "/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ username: email.trim(), password }),
      },
      isChallenge,
    ),
  verify: (token: string, code: string, sessionId?: string) =>
    request<VerifyResult>(
      "/auth/verify-2fa",
      {
        ...json({ code, ...(sessionId ? { kick_session_id: sessionId } : {}) }),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      },
      isVerification,
    ),
  resend: (token: string) =>
    request<ChallengeResponse>(
      "/auth/resend-2fa",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      isChallenge,
    ),
  changePassword: (oldPassword: string, newPassword: string) =>
    request(
      "/auth/change-password",
      json({ old_password: oldPassword, new_password: newPassword }),
    ),
  logout: () => request("/auth/logout", { method: "POST" }),
};
