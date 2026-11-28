import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../auth/api";
import type { ActiveSession, ChallengeResponse } from "../auth/api";
import type { Challenge } from "../auth/useAuth";
import { Icon } from "../components/Icon";
import { FormError, SubmitButton } from "../components/Fields";
import { useAction } from "../hooks/useAction";

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
function maskIP(ip: string) {
  if (ip.includes(".")) return `${ip.split(".").slice(0, 2).join(".")}.*.*`;
  if (ip.includes(":")) return `${ip.split(":").slice(0, 2).join(":")}:…`;
  return "Скрыт";
}
function deviceName(ua: string) {
  const system = /Windows/i.test(ua)
    ? "Windows"
    : /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad/i.test(ua)
        ? "iOS"
        : /Macintosh|Mac OS/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Другое устройство";
  return [browser, system].filter(Boolean).join(" · ");
}

export function TwoFactor({
  challenge,
  onChallenge,
  onComplete,
  onBack,
  onExpired,
}: {
  challenge: Challenge;
  onChallenge: (data: ChallengeResponse, email: string) => void;
  onComplete: () => Promise<void>;
  onBack: () => void;
  onExpired: () => void;
}) {
  const [code, setCode] = useState("");
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [resendAt, setResendAt] = useState(challenge.resendAt);
  const [sent, setSent] = useState(false);
  const { busy, error, run, setError } = useAction();
  const now = useNow();
  const secondsLeft = Math.max(
    0,
    Math.ceil((challenge.expiresAt - now) / 1000),
  );
  const resendLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setResendAt(challenge.resendAt);
  }, [challenge.resendAt]);
  useEffect(() => {
    if (sessions) heading.current?.focus();
  }, [sessions]);
  const handleFailure = (cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 401) {
      onExpired();
      return;
    }
    if (cause instanceof ApiError && cause.status === 429)
      setResendAt(Date.now() + cause.retryAfter * 1000);
    throw cause;
  };
  const verify = (sessionId?: string) =>
    void run(async () => {
      try {
        const result = await api.verify(challenge.token, code, sessionId);
        if ("status" in result) setSessions(result.active_sessions);
        else await onComplete();
      } catch (cause) {
        handleFailure(cause);
      }
    });
  const resend = () =>
    void run(async () => {
      try {
        const result = await api.resend(challenge.token);
        setCode("");
        setSessions(null);
        setSent(true);
        onChallenge(result, challenge.email);
      } catch (cause) {
        handleFailure(cause);
      }
    });
  return (
    <>
      <button
        type="button"
        className="back-button"
        onClick={onBack}
        disabled={busy}
      >
        <Icon name="back" /> Другой аккаунт
      </button>
      <span className="section-kicker">
        {sessions ? "ВАШИ УСТРОЙСТВА" : "ЕЩЁ ОДИН ШАГ"}
      </span>
      <h2 ref={heading} tabIndex={-1}>
        {sessions ? "Выберите сессию" : "Проверьте почту"}
      </h2>
      <p className="form-description">
        {sessions ? (
          "В аккаунт уже вошли на двух устройствах. Завершите одну из сессий, чтобы продолжить здесь."
        ) : (
          <>
            Отправили шестизначный код на
            <br />
            <strong className="email-display">{challenge.email}</strong>
          </>
        )}
      </p>
      {secondsLeft === 0 ? (
        <div className="expired-state" role="alert">
          <Icon name="lock" />
          <strong>Время подтверждения истекло</strong>
          <p>Войдите заново, чтобы получить новый код.</p>
          <button className="primary-button" onClick={onExpired}>
            Вернуться ко входу
            <Icon name="arrow" />
          </button>
        </div>
      ) : sessions ? (
        <>
          <div className="session-list">
            {sessions.map((session) => (
              <article className="session-card" key={session.id}>
                <span className="session-icon">
                  <Icon name="device" />
                </span>
                <div className="session-details">
                  <strong>{deviceName(session.user_agent)}</strong>
                  <span>IP: {maskIP(session.ip_address)}</span>
                  <span>
                    Вход:{" "}
                    {new Intl.DateTimeFormat("ru-RU", {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(session.created_at))}
                  </span>
                  <button
                    type="button"
                    className="session-end"
                    disabled={busy}
                    onClick={() => verify(session.id)}
                  >
                    Завершить сессию и войти <Icon name="arrow" />
                  </button>
                </div>
              </article>
            ))}
          </div>
          <p className="code-timer">
            Код действует ещё {formatTime(secondsLeft)}
          </p>
          <FormError message={error} />
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setSessions(null);
              setError("");
            }}
            disabled={busy}
          >
            Назад к коду
          </button>
        </>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              verify();
            }}
            aria-label="Подтверждение входа"
            aria-busy={busy}
          >
            <div className="field">
              <label htmlFor="code">Код подтверждения</label>
              <input
                id="code"
                className="code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                minLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                }
                required
                autoFocus
                disabled={busy}
                aria-describedby="code-timer"
              />
            </div>
            <p id="code-timer" className="code-timer">
              Код действует ещё {formatTime(secondsLeft)}
            </p>
            <FormError message={error} />
            {sent && (
              <p className="success-message" role="status">
                Новый код отправлен. Используйте последнее письмо.
              </p>
            )}
            <SubmitButton busy={busy}>Подтвердить вход</SubmitButton>
          </form>
          <div className="resend-row">
            <span>Не получили письмо?</span>
            <button
              type="button"
              className="text-button"
              disabled={busy || resendLeft > 0}
              onClick={resend}
            >
              {resendLeft > 0
                ? `Отправить повторно через ${resendLeft} с`
                : "Отправить код повторно"}
            </button>
          </div>
          <div className="auth-hint">
            <Icon name="mail" />
            <span>
              Письмо может прийти с небольшой задержкой. Также проверьте папку
              «Спам».
            </span>
          </div>
        </>
      )}
    </>
  );
}
