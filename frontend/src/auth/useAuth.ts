import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { ChallengeResponse, CurrentUser } from "./api";

export interface Challenge {
  token: string;
  email: string;
  expiresAt: number;
  resendAt: number;
}
type AuthState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "login" }
  | { kind: "challenge"; challenge: Challenge }
  | {
      kind: "password" | "authenticated";
      user: CurrentUser;
      verifiedInTab: boolean;
    };

function readChallenge(storageKey: string): Challenge | null {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(storageKey) || "null",
    ) as Challenge | null;
    if (
      value &&
      typeof value.token === "string" &&
      typeof value.email === "string" &&
      Number.isFinite(value.expiresAt) &&
      Number.isFinite(value.resendAt) &&
      value.expiresAt > Date.now()
    )
      return value;
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Restricted browser storage: the flow still works in memory. */
  }
  return null;
}

export function useAuth(desktop = false) {
  const storageKey = desktop
    ? "dictum.auth.desktop-challenge.v1"
    : "dictum.auth.challenge.v1";
  const revision = useRef(0);
  const [state, setState] = useState<AuthState>({ kind: "loading" });
  const clearChallenge = useCallback(() => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Storage may be disabled. */
    }
  }, [storageKey]);
  const acceptUser = useCallback(
    (user: CurrentUser, verifiedInTab = false) => {
      clearChallenge();
      setState((previous) => ({
        kind: user.is_temporary_password ? "password" : "authenticated",
        user,
        verifiedInTab:
          verifiedInTab ||
          ((previous.kind === "password" || previous.kind === "authenticated") &&
            previous.user.user_id === user.user_id &&
            previous.verifiedInTab),
      }));
    },
    [clearChallenge],
  );

  const refresh = useCallback(async () => {
    const requestRevision = ++revision.current;
    try {
      const user = await api.me();
      if (revision.current === requestRevision) acceptUser(user);
    } catch (error) {
      if (revision.current !== requestRevision) return;
      if (error instanceof ApiError && error.status === 401) {
        const challenge = readChallenge(storageKey);
        setState(
          challenge ? { kind: "challenge", challenge } : { kind: "login" },
        );
      } else {
        setState({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Не удалось проверить сессию",
        });
      }
    }
  }, [acceptUser, storageKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const sync = () => {
      if (
        document.visibilityState === "visible" &&
        (state.kind === "authenticated" || state.kind === "password")
      )
        void refresh();
    };
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [state.kind, refresh]);

  const startChallenge = (data: ChallengeResponse, email: string) => {
    revision.current++;
    const challenge: Challenge = {
      token: data.pre_auth_token,
      email,
      expiresAt: Date.now() + data.expires_in * 1000,
      resendAt: Date.now() + data.resend_after * 1000,
    };
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(challenge));
    } catch {
      /* In-memory fallback. */
    }
    setState({ kind: "challenge", challenge });
  };
  const goToLogin = () => {
    revision.current++;
    clearChallenge();
    setState({ kind: "login" });
  };
  const completeLogin = async (email: string) => {
    const requestRevision = ++revision.current;
    clearChallenge();
    try {
      const user = await api.me();
      if (requestRevision === revision.current)
        acceptUser(user, user.email === email);
    } catch (error) {
      if (requestRevision !== revision.current) return;
      setState({
        kind: "error",
        message:
          error instanceof ApiError && error.status === 401
            ? "Не удалось сохранить сессию. Разрешите cookie для приложения и войдите заново."
            : error instanceof Error
              ? error.message
              : "Не удалось проверить сессию",
      });
    }
  };
  const logout = async () => {
    await api.logout(); // Stay on the page on failure: the server session may still be active.
    goToLogin();
  };
  return { state, startChallenge, goToLogin, refresh, completeLogin, logout };
}
