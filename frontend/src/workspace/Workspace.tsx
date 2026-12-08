import { useEffect, useRef } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { Brand, Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { FormError } from "../components/Fields";
import type { CurrentUser } from "../auth/api";
import { useAction } from "../hooks/useAction";
import { Home } from "../pages/Home";
import { History } from "../pages/History";
import { RecordingDetail } from "../pages/RecordingDetail";
import { RegisterAccount } from "../pages/RegisterAccount";
import { Settings } from "../pages/Settings";
import { Templates } from "../pages/Templates";
import { TemplateEditor } from "../pages/TemplateEditor";
import { TemplateProvider } from "../templates/TemplateContext";
import { RecordingProvider, useRecording } from "../recording/RecordingContext";
import { EmptyState, PageHeading } from "./components";
import "./workspace.css";

const navigation: { to: string; title: string; icon: IconName }[] = [
  { to: "/", title: "Запись", icon: "mic" },
  { to: "/history", title: "История", icon: "history" },
  { to: "/settings", title: "Настройки", icon: "settings" },
];

function WorkspaceLayout({ onLogout }: { onLogout: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const recording = useRecording();
  const active = [
    "requesting",
    "recording",
    "paused",
    "stopping",
    "uploading",
  ].includes(recording.phase);
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current !== pathname) {
      main.current?.focus();
      window.scrollTo(0, 0);
      previousPath.current = pathname;
    }
  }, [pathname]);
  return (
    <div className="workspace">
      <a className="skip-link" href="#workspace-main">
        Перейти к содержимому
      </a>
      <header className="workspace-header">
        <Link to="/" aria-label="Dictum AI — запись приёма">
          <Brand />
        </Link>
        <div className="workspace-header-actions">
          {import.meta.env.VITE_DEMO_MODE === "true" && (
            <span className="demo-badge">
              <span />
              Демо
            </span>
          )}
          <button
            className="logout-button"
            disabled={busy}
            onClick={() => {
              if (
                active &&
                !window.confirm(
                  "Выйти из аккаунта? Незавершённая запись будет остановлена. Неотправленное аудио сохранится только при наличии резервной копии.",
                )
              )
                return;
              void run(onLogout);
            }}
          >
            <Icon name="logout" />
            {busy ? "Выходим…" : "Выйти"}
          </button>
        </div>
      </header>
      <aside className="workspace-sidebar">
        <span className="nav-caption">Рабочее пространство</span>
        <nav className="workspace-nav" aria-label="Основная навигация">
          {navigation.map(({ to, title, icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                isActive ? "nav-item active" : "nav-item"
              }
            >
              <Icon name={icon} />
              <span>{title}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-mark">
            <Icon name="wave" />
          </span>
          <small>© {new Date().getFullYear()} Dictum AI</small>
        </div>
      </aside>
      <main
        id="workspace-main"
        ref={main}
        className="workspace-main"
        tabIndex={-1}
      >
        <FormError message={error} />
        {pathname !== "/" && (active || recording.phase === "processing") && (
          <Link className="consultation-banner" to="/">
            <Icon name="mic" />
            {recording.phase === "processing"
              ? "Консультация обрабатывается"
              : "Консультация продолжается — вернуться к записи"}
            <Icon name="arrow" />
          </Link>
        )}
        <Outlet />
      </main>
    </div>
  );
}

export function Workspace({
  onLogout,
  onSessionEnded,
  user,
}: {
  onLogout: () => Promise<void>;
  onSessionEnded: (reason: "account_deleted" | "expired") => void;
  user: CurrentUser;
}) {
  return (
    <TemplateProvider key={user.user_id}>
      <RecordingProvider userId={user.user_id}>
        <Routes>
          <Route element={<WorkspaceLayout onLogout={onLogout} />}>
            <Route index element={<Home />} />
            <Route path="history" element={<History />} />
            <Route
              path="history/:id"
              element={<RecordingDetail userId={user.user_id} />}
            />
            <Route
              path="settings"
              element={<Settings user={user} onSessionEnded={onSessionEnded} />}
            />
            <Route
              path="settings/accounts/new"
              element={
                user.can_register_accounts === true ? (
                  <RegisterAccount
                    onExpired={() => onSessionEnded("expired")}
                  />
                ) : (
                  <Navigate to="/settings" replace />
                )
              }
            />
            <Route path="settings/templates" element={<Templates />} />
            <Route
              path="settings/templates/new"
              element={<TemplateEditor key="new" />}
            />
            <Route path="settings/templates/:id" element={<TemplateEditor />} />
            <Route
              path="*"
              element={
                <div className="page-content">
                  <PageHeading title="Страница не найдена" />
                  <EmptyState
                    title="Такой страницы нет"
                    description="Проверьте адрес или вернитесь к записи приёма."
                    to="/"
                    action="На главную"
                  />
                </div>
              }
            />
          </Route>
        </Routes>
      </RecordingProvider>
    </TemplateProvider>
  );
}
