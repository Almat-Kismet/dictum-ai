import type { ActiveSession } from "../auth/api";
import { Icon } from "./Icon";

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

export function SessionList({
  sessions,
  busy,
  onSelect,
}: {
  sessions: ActiveSession[];
  busy: boolean;
  onSelect: (sessionId: string) => void;
}) {
  return (
    <div className="session-list">
      {sessions.map((session) => (
        <article className="session-card" key={session.id}>
          <span className="session-icon">
            <Icon name="device" />
          </span>
          <div className="session-details">
            <strong>
              {session.client_type === "desktop"
                ? "Dictum AI Agent"
                : deviceName(session.user_agent)}
            </strong>
            {session.client_type === "web" && (
              <span>{session.is_current ? "Текущий браузер" : "Браузер"}</span>
            )}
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
              onClick={() => onSelect(session.id)}
            >
              Завершить сессию и войти <Icon name="arrow" />
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
