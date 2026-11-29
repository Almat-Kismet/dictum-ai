import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { DemoNote, PageHeading } from "../workspace/components";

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

export function Settings() {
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
            <span>Email</span>
            <strong>doctor@example.com</strong>
          </div>
          <span className="field-demo-label">Пример</span>
        </div>
      </section>
      <section className="settings-section">
        <h2>Подписка</h2>
        <div className="settings-card">
          <span className="list-icon">
            <Icon name="calendar" />
          </span>
          <div className="settings-value">
            <span>Истекает</span>
            <strong>31 декабря 2026 г.</strong>
          </div>
          <span className="field-demo-label">Пример</span>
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
      <DemoNote>
        Email и срок подписки приведены для примера. Данные аккаунта пока не
        подключены.
      </DemoNote>
    </div>
  );
}
