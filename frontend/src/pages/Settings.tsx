import { Link } from "react-router-dom";
import { api, ApiError } from "../auth/api";
import type { CurrentUser } from "../auth/api";
import { FormError } from "../components/Fields";
import { Icon } from "../components/Icon";
import { useAction } from "../hooks/useAction";
import { useRecording } from "../recording/RecordingContext";
import { PageHeading } from "../workspace/components";

const subscriptionDate = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "long",
  timeZone: "Asia/Almaty",
});

function DocumentLink({ title, url }: { title: string; url?: string }) {
  const available = url && /^https?:\/\//.test(url);
  return (
    <section className="settings-section">
      <h2>{title}</h2>
      <div className="settings-card settings-document">
        <div>
          <strong>
            {title === "Privacy Policy"
              ? "Политика конфиденциальности"
              : "Пользовательское соглашение"}
          </strong>
          <p>v1.0 от 25.07.2026</p>
          {!available && <small>Документ пока недоступен</small>}
        </div>
        {available ? (
          <a
            className="button button-secondary"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Открыть
            <Icon name="external" />
          </a>
        ) : (
          <button className="button button-secondary" disabled>
            Открыть
            <Icon name="external" />
          </button>
        )}
      </div>
    </section>
  );
}

export function Settings({
  user,
  onSessionEnded,
}: {
  user: CurrentUser;
  onSessionEnded: (reason: "account_deleted" | "expired") => void;
}) {
  const { busy, error, run } = useAction();
  const { clearRecording } = useRecording();
  const expiration = user.subscription_expires_at;

  const deleteAccount = () => {
    if (
      !window.confirm(
        `Удалить аккаунт ${user.email}? Доступ к аккаунту и результатам консультаций будет утрачен. Действие необратимо.`,
      )
    )
      return;

    void run(async () => {
      try {
        await api.deleteAccount(user.user_id);
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) {
          onSessionEnded("expired");
          return;
        }
        throw cause;
      }
      void clearRecording();
      onSessionEnded("account_deleted");
    });
  };

  return (
    <div className="page-content settings-page">
      <PageHeading
        title="Настройки"
        description="Аккаунт, подписка и ваши шаблоны."
      />
      <section className="settings-section">
        <h2>Аккаунт</h2>
        <div className="settings-card">
          <span className="list-icon">
            <Icon name="mail" />
          </span>
          <div className="settings-value">
            <span>Логин</span>
            <strong>{user.email}</strong>
          </div>
        </div>
      </section>
      <section className="settings-section">
        <h2>Подписка</h2>
        <div className="settings-card">
          <span className="list-icon">
            <Icon name="calendar" />
          </span>
          <div className="settings-value">
            <span>Дата окончания</span>
            <strong>
              {expiration ? (
                <time dateTime={expiration}>
                  {subscriptionDate.format(new Date(expiration))}
                </time>
              ) : (
                "Срок подписки не указан"
              )}
            </strong>
          </div>
        </div>
      </section>
      <section className="settings-section">
        <h2>Шаблон</h2>
        <Link className="settings-card settings-link" to="/settings/templates">
          <span className="list-icon">
            <Icon name="document" />
          </span>
          <div className="settings-value">
            <strong>Мои шаблоны</strong>
            <span>Структура консультативного листа</span>
          </div>
          <Icon name="chevron" />
        </Link>
      </section>
      <DocumentLink
        title="Privacy Policy"
        url={import.meta.env.VITE_PRIVACY_URL}
      />
      <DocumentLink
        title="User Agreement"
        url={import.meta.env.VITE_TERMS_URL}
      />
      <div className="settings-section">
        <FormError message={error} />
        <button
          type="button"
          className="button button-delete"
          disabled={busy}
          onClick={deleteAccount}
        >
          {busy ? "Удаляем аккаунт…" : "Удалить аккаунт"}
        </button>
      </div>
    </div>
  );
}
