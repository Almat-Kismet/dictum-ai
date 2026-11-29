import { useEffect } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";

export function PageHeading({
  title,
  description,
  back,
  backLabel,
  children,
}: {
  title: string;
  description?: string;
  back?: string;
  backLabel?: string;
  children?: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · Dictum AI`;
  }, [title]);
  return (
    <header className="page-heading">
      {back && (
        <Link className="page-back" to={back}>
          <Icon name="back" />
          {backLabel || "Назад"}
        </Link>
      )}
      <div className="page-heading-row">
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {children}
      </div>
    </header>
  );
}

export function EmptyState({
  title,
  description,
  to,
  action,
}: {
  title: string;
  description: string;
  to?: string;
  action?: string;
}) {
  return (
    <section className="empty-state">
      <span className="empty-icon">
        <Icon name="document" />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {to && (
        <Link className="button button-secondary" to={to}>
          {action || "Назад"}
          <Icon name="arrow" />
        </Link>
      )}
    </section>
  );
}

export function DemoNote({ children }: { children?: ReactNode }) {
  return (
    <p className="demo-note">
      {children ||
        "Демонстрационные данные. Изменения сохраняются до перезагрузки страницы."}
    </p>
  );
}
