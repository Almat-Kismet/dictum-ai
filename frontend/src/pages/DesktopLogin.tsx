import { useEffect, useRef, useState } from "react";
import { api } from "../auth/api";
import type { ActiveSession, CurrentUser } from "../auth/api";
import { FormError } from "../components/Fields";
import { SessionList } from "../components/SessionList";
import { useAction } from "../hooks/useAction";

const base64Url = /^[A-Za-z0-9_-]{43}$/;

export interface DesktopAttempt {
  port: number;
  state: string;
  challenge: string;
}

export function parseDesktopAttempt(search: string): DesktopAttempt | null {
  const params = new URLSearchParams(search);
  const port = params.get("port") ?? "";
  const state = params.get("state") ?? "";
  const challenge = params.get("code_challenge") ?? "";
  if (
    ["port", "state", "code_challenge"].some(
      (name) => params.getAll(name).length !== 1,
    ) ||
    !/^[1-9][0-9]{0,4}$/.test(port) ||
    Number(port) > 65535 ||
    !base64Url.test(state) ||
    !base64Url.test(challenge)
  )
    return null;
  return { port: Number(port), state, challenge };
}

export function DesktopLogin({
  attempt,
  user,
  autoContinue,
  onSwitchAccount,
}: {
  attempt: DesktopAttempt;
  user: CurrentUser;
  autoContinue: boolean;
  onSwitchAccount: () => Promise<void>;
}) {
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [returning, setReturning] = useState(false);
  const { busy, error, run } = useAction();
  const started = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const authorize = (sessionId?: string) =>
    run(async () => {
      const result = await api.authorizeDesktop(
        attempt.port,
        attempt.challenge,
        user.user_id,
        sessionId,
      );
      if (!active.current) return;
      if (result.status === "session_limit_exceeded") {
        setSessions(result.active_sessions);
        return;
      }
      const callback = new URL(`http://127.0.0.1:${attempt.port}/callback`);
      callback.search = new URLSearchParams({
        code: result.code,
        state: attempt.state,
      }).toString();
      setReturning(true);
      window.location.replace(callback.href);
    });

  useEffect(() => {
    if (autoContinue && !started.current) {
      started.current = true;
      void authorize();
    }
  });

  return (
    <>
      <h2>{sessions ? "Выберите сессию" : "Вход в Dictum AI Agent"}</h2>
      {returning ? (
        <p className="form-description" role="status">
          Возвращаемся в Dictum AI Agent…
        </p>
      ) : (
        <>
          {sessions ? (
            <>
              <p className="form-description">
                В аккаунте {user.email} уже две сессии. Выберите, какую завершить
                для входа в агент.
              </p>
              <SessionList
                sessions={sessions}
                busy={busy}
                onSelect={(sessionId) => void authorize(sessionId)}
              />
            </>
          ) : (
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void authorize()}
            >
              {busy ? "Подключаем агент…" : `Продолжить как ${user.email}`}
            </button>
          )}
          <FormError message={error} />
          <button
            type="button"
            className="text-button password-logout"
            disabled={busy}
            onClick={() => void run(onSwitchAccount)}
          >
            Войти под другим аккаунтом
          </button>
        </>
      )}
    </>
  );
}
