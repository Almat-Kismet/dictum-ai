import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { api } from "../auth/api";
import type { ActiveSession, ChallengeResponse } from "../auth/api";
import { FormError, PasswordField, SubmitButton } from "../components/Fields";
import { SessionList } from "../components/SessionList";
import { useAction } from "../hooks/useAction";

function LegalLink({ url, children }: { url?: string; children: ReactNode }) {
  // Documents are supplied by the owner; don't invent legal text or dead links.
  return url && /^https?:\/\//.test(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <span className="legal-name">{children}</span>
  );
}
export function Login({
  onChallenge,
  onComplete,
}: {
  onChallenge: (data: ChallengeResponse, email: string) => void;
  onComplete: () => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const { busy, error, run, setError } = useAction();
  const sessionHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (sessions) sessionHeading.current?.focus();
  }, [sessions]);

  const login = (sessionId?: string) =>
    void run(async () => {
      const result = await api.login(email, password, sessionId);
      if ("status" in result && result.status === "session_limit_exceeded") {
        setSessions(result.active_sessions);
        return;
      }
      setPassword("");
      if ("status" in result) onChallenge(result, email.trim());
      else await onComplete();
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    login();
  };

  if (sessions)
    return (
      <>
        <h2 ref={sessionHeading} tabIndex={-1}>
          Выберите сессию
        </h2>
        <p className="form-description">
          В аккаунте уже есть две активные сессии. Завершите одну, чтобы
          продолжить здесь.
        </p>
        <SessionList sessions={sessions} busy={busy} onSelect={login} />
        <FormError message={error} />
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => {
            setPassword("");
            setSessions(null);
            setError("");
          }}
        >
          Вернуться ко входу
        </button>
      </>
    );

  return (
    <>
      <h2>Войдите в Dictum AI</h2>
      <form onSubmit={submit} aria-label="Вход в аккаунт" aria-busy={busy}>
        <fieldset disabled={busy}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              placeholder="doctor@clinic.kz"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              maxLength={254}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <PasswordField
            id="password"
            label="Пароль"
            placeholder="Введите пароль"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </fieldset>
        <FormError message={error} />
        <SubmitButton busy={busy}>Войти</SubmitButton>
      </form>
      <p className="legal">
        Нажимая кнопку «Войти», вы принимаете условия{" "}
        <LegalLink url={import.meta.env.VITE_TERMS_URL}>
          Пользовательского соглашения
        </LegalLink>{" "}
        (v1.0 от 25.07.2026) и даете согласие на обработку данных в соответствии
        с{" "}
        <LegalLink url={import.meta.env.VITE_PRIVACY_URL}>
          Политикой конфиденциальности
        </LegalLink>{" "}
        (v1.0 от 25.07.2026)
      </p>
    </>
  );
}
