import { useEffect, useState } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth/useAuth";
import { AuthLayout } from "./components/AuthLayout";
import { Icon } from "./components/Icon";
import { legalDocuments } from "./legal/documents";
import { LegalDocumentPage } from "./pages/LegalDocument";
import { Login } from "./pages/Login";
import { TwoFactor } from "./pages/TwoFactor";
import { ChangePassword } from "./pages/ChangePassword";
import { DesktopLogin, parseDesktopAttempt } from "./pages/DesktopLogin";
import type { DesktopAttempt } from "./pages/DesktopLogin";
import { Workspace } from "./workspace/Workspace";

export function App() {
  return (
    <Routes>
      {Object.values(legalDocuments).map((document) => (
        <Route
          key={document.path}
          path={document.path}
          element={<LegalDocumentPage document={document} />}
        />
      ))}
      <Route path="/desktop-login" element={<DesktopLoginRoute />} />
      <Route path="*" element={<SessionApp />} />
    </Routes>
  );
}

function DesktopLoginRoute() {
  const { search } = useLocation();
  const attempt = parseDesktopAttempt(search);
  if (!attempt)
    return (
      <AuthLayout>
        <h2>Ссылка для входа недействительна</h2>
        <p className="form-description">
          Откройте Dictum AI Agent и начните вход заново.
        </p>
      </AuthLayout>
    );
  return <SessionApp key={search} desktopAttempt={attempt} />;
}

function SessionApp({ desktopAttempt }: { desktopAttempt?: DesktopAttempt }) {
  const { state, startChallenge, goToLogin, refresh, completeLogin, logout } =
    useAuth(Boolean(desktopAttempt));
  const [notice, setNotice] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (desktopAttempt) {
      document.title = "Вход в Dictum AI Agent · Dictum AI";
      return;
    }
    if (state.kind === "loading" || state.kind === "error") return;
    if (state.kind === "authenticated") {
      if (["/login", "/verify", "/change-password"].includes(location.pathname))
        void navigate("/", { replace: true });
      return;
    }
    const path =
      state.kind === "password"
        ? "/change-password"
        : state.kind === "challenge"
          ? "/verify"
          : "/login";
    if (location.pathname !== path) void navigate(path, { replace: true });
    document.title = `${state.kind === "password" ? "Новый пароль" : state.kind === "challenge" ? "Подтверждение входа" : "Вход"} · Dictum AI`;
  }, [state.kind, location.pathname, navigate, desktopAttempt]);
  const expired = () => {
    setNotice("Сессия подтверждения истекла. Войдите заново.");
    goToLogin();
  };
  if (state.kind === "authenticated" && desktopAttempt)
    return (
      <AuthLayout>
        <DesktopLogin
          key={state.user.user_id}
          attempt={desktopAttempt}
          user={state.user}
          autoContinue={state.verifiedInTab}
          onSwitchAccount={logout}
        />
      </AuthLayout>
    );
  if (state.kind === "authenticated")
    return (
      <Workspace
        key={state.user.user_id}
        user={state.user}
        onLogout={logout}
        onSessionEnded={(reason) => {
          setNotice(
            reason === "account_deleted"
              ? "Аккаунт удалён"
              : "Сессия истекла. Войдите заново.",
          );
          goToLogin();
        }}
      />
    );
  return (
    <AuthLayout>
      {desktopAttempt && (
        <p className="form-description">Подключение Dictum AI Agent</p>
      )}
      {state.kind === "loading" ? (
        <div className="loading-state" role="status">
          <span className="spinner" />
          <p>Проверяем вашу сессию…</p>
        </div>
      ) : state.kind === "error" ? (
        <>
          <h2>Не удалось подключиться</h2>
          <p className="form-description">{state.message}</p>
          <button className="primary-button" onClick={() => void refresh()}>
            Попробовать ещё раз
            <Icon name="arrow" />
          </button>
          <button
            type="button"
            className="text-button password-logout"
            onClick={goToLogin}
          >
            Вернуться ко входу
          </button>
        </>
      ) : state.kind === "login" ? (
        <>
          {notice && (
            <div className="notice" role="status">
              {notice}
            </div>
          )}
          <Login
            onComplete={(email) => {
              setNotice("");
              return completeLogin(email);
            }}
            onChallenge={(data, email) => {
              setNotice("");
              startChallenge(data, email);
            }}
          />
        </>
      ) : state.kind === "challenge" ? (
        <TwoFactor
          challenge={state.challenge}
          onChallenge={startChallenge}
          onComplete={completeLogin}
          onBack={goToLogin}
          onExpired={expired}
        />
      ) : (
        <ChangePassword
          onComplete={refresh}
          onLogout={logout}
          onExpired={expired}
        />
      )}
    </AuthLayout>
  );
}
