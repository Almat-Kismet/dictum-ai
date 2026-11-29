import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useDemo } from "../workspace/DemoContext";
import { DemoNote, EmptyState, PageHeading } from "../workspace/components";
import { formatDate } from "../workspace/demo";

const statuses = {
  done: "Готово",
  processing: "Обработка",
  error: "Ошибка",
} as const;

export function History() {
  const { recordings } = useDemo();
  return (
    <div className="page-content">
      <PageHeading
        title="История записей"
        description="Консультации и готовые консультативные листы."
      />
      {recordings.length ? (
        <section className="recordings-list" aria-label="Записи консультаций">
          {recordings.map((recording) => (
            <Link
              className="recording-row"
              to={`/history/${recording.id}`}
              key={recording.id}
            >
              <span className="list-icon">
                <Icon name="document" />
              </span>
              <div className="recording-row-info">
                <h2>{recording.title}</h2>
                <time dateTime={recording.createdAt}>
                  {formatDate(recording.createdAt, true)}
                </time>
              </div>
              <span className={`status-badge status-${recording.status}`}>
                <span />
                {statuses[recording.status]}
              </span>
              <Icon name="chevron" className="row-chevron" />
            </Link>
          ))}
        </section>
      ) : (
        <EmptyState
          title="Записей пока нет"
          description="Здесь появятся ваши консультации."
          to="/"
          action="Начать запись"
        />
      )}
      <DemoNote>
        Показаны примеры записей. История аккаунта пока не подключена.
      </DemoNote>
    </div>
  );
}
