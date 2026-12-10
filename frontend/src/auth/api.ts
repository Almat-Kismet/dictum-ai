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
  email: string;
  can_register_accounts?: boolean;
  subscription_expires_at: string | null;
}
interface AccountRegistration {
  email: string;
  temporary_password: string;
  first_name: string;
  last_name: string;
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
  client_type?: "web" | "desktop";
  is_current?: boolean;
}
export type DesktopAuthorization =
  | { status: "authorized"; code: string }
  | { status: "session_limit_exceeded"; active_sessions: ActiveSession[] };
export type VerifyResult =
  | { status: "session_limit_exceeded"; active_sessions: ActiveSession[] }
  | { access_token: string; is_temporary_password: boolean };
export type LoginResult = ChallengeResponse | VerifyResult;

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
  (data.expires_in === undefined ||
    (typeof data.expires_in === "number" &&
      Number.isFinite(data.expires_in) &&
      data.expires_in > 0)) &&
  (data.resend_after === undefined ||
    (typeof data.resend_after === "number" &&
      Number.isFinite(data.resend_after) &&
      data.resend_after >= 0));

type ChallengeWire = Omit<ChallengeResponse, "expires_in" | "resend_after"> & {
  expires_in?: number;
  resend_after?: number;
};

function normalizeChallenge(data: ChallengeWire): ChallengeResponse {
  // The original Bubble backend omits timing metadata; its code TTL is 5 minutes.
  // These values drive the UI only. The server still verifies token/code expiry.
  return {
    ...data,
    expires_in: data.expires_in ?? 300,
    resend_after: data.resend_after ?? 60,
  };
}
const isUser = (data: Record<string, unknown>) =>
  typeof data.user_id === "string" &&
  typeof data.is_temporary_password === "boolean" &&
  typeof data.email === "string" &&
  data.email.length > 0 &&
  (data.can_register_accounts === undefined ||
    typeof data.can_register_accounts === "boolean") &&
  (data.subscription_expires_at === null ||
    (typeof data.subscription_expires_at === "string" &&
      Number.isFinite(Date.parse(data.subscription_expires_at))));
const isSessionLimit = (data: Record<string, unknown>) =>
  data.status === "session_limit_exceeded" &&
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
  });
const isVerification = (data: Record<string, unknown>) =>
  (data.status === undefined &&
    typeof data.access_token === "string" &&
    data.access_token.length > 0 &&
    typeof data.is_temporary_password === "boolean") ||
  isSessionLimit(data);

export const api = {
  me: () => request<CurrentUser>("/auth/me", {}, isUser),
  registerAccount: (account: AccountRegistration) =>
    request<{ user_id: string }>(
      "/auth/admin/accounts",
      json(account),
      (data) => typeof data.user_id === "string" && data.user_id.length > 0,
    ),
  authorizeDesktop: (
    port: number,
    codeChallenge: string,
    userId: string,
    sessionId?: string,
  ) =>
    request<DesktopAuthorization>(
      "/auth/desktop/authorize",
      json({
        port,
        code_challenge: codeChallenge,
        expected_user_id: userId,
        kick_session_id: sessionId,
      }),
      (data) =>
        (data.status === "authorized" &&
          typeof data.code === "string" &&
          /^[A-Za-z0-9_-]{43}$/.test(data.code)) ||
        isSessionLimit(data),
    ),
  deleteAccount: (userId: string) =>
    request(
      "/auth/me",
      { method: "DELETE", headers: { "X-Expected-User-Id": userId } },
      (data) => data.status === "account_deleted",
    ),
  login: async (
    email: string,
    password: string,
    sessionId?: string,
  ): Promise<LoginResult> => {
    const form = new URLSearchParams({
      username: email.trim(),
      password,
      remember_browser: "true",
    });
    if (sessionId) form.set("kick_session_id", sessionId);
    const data = await request<ChallengeWire | VerifyResult>(
      "/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      },
      (data) => isChallenge(data) || isVerification(data),
    );
    return "status" in data && data.status === "2fa_required"
      ? normalizeChallenge(data)
      : data;
  },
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
  resend: async (token: string) => {
    try {
      const data = await request<ChallengeWire>(
        "/auth/resend-2fa",
        { method: "POST", headers: { Authorization: `Bearer ${token}` } },
        isChallenge,
      );
      return normalizeChallenge(data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ApiError(
          "Повторная отправка пока недоступна на сервере. Чтобы получить новый код, вернитесь ко входу кнопкой «Другой аккаунт» и введите email и пароль заново.",
          404,
        );
      throw error;
    }
  },
  changePassword: (oldPassword: string, newPassword: string) =>
    request(
      "/auth/change-password",
      json({ old_password: oldPassword, new_password: newPassword }),
    ),
  logout: () => request("/auth/logout", { method: "POST" }),
};
