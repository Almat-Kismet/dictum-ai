import { useState } from "react";
import { useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useJobs } from "../recording/useJobs";
import { FormError } from "../components/Fields";
import type { Recording } from "../workspace/demo";
import { formatDate } from "../workspace/demo";
import { EmptyState, PageHeading } from "../workspace/components";
import { CopyButton } from "../workspace/CopyButton";
import { defaultOutputOptions } from "../workspace/report";
import type { OutputOptions } from "../workspace/report";

function readOutputOptions(storageKey: string): OutputOptions {
  try {
    const saved: Partial<OutputOptions> | null = JSON.parse(
      window.localStorage.getItem(storageKey) ?? "null",
    );
    if (
      typeof saved?.headings === "boolean" &&
      typeof saved.bold === "boolean" &&
      typeof saved.separate === "boolean"
    )
      return {
        headings: saved.headings,
        bold: saved.bold,
        separate: saved.separate,
      };
  } catch {
    // The browser storage may be unavailable or contain an invalid value.
  }
  return defaultOutputOptions;
}

function ReportView({
  recording,
  userId,
}: {
  recording: Recording;
  userId: string;
}) {
  const storageKey = `dictum.report-output.${userId}`;
  const [options, setOptions] = useState(() => readOutputOptions(storageKey));
  const updateOptions = (change: Partial<OutputOptions>) => {
    const next = { ...options, ...change };
    setOptions(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Formatting remains usable for the open report.
    }
  };

  return (
    <>
      <div className="report-layout">
        <section
          className="report-preview"
          aria-label="Превью консультативного листа"
        >
          <div className="report-paper-heading">
            <Icon name="document" />
            <span>Консультативный лист</span>
            <span className="paper-label">ПРЕВЬЮ</span>
          </div>
          <div
            className={`report-sections ${options.separate ? "sections-separated" : ""}`}
          >
            {recording.sections.map((section) => (
              <div className="report-section" key={section.id}>
                <div className="report-section-content">
                  {options.headings && section.title && (
                    <h2
                      className={
                        options.bold ? "section-title is-bold" : "section-title"
                      }
                    >
                      {section.title}
                    </h2>
                  )}
                  <p>{section.text}</p>
                </div>
                {options.separate && (
                  <CopyButton sections={[section]} options={options} />
                )}
              </div>
            ))}
          </div>
          <div className="report-paper-footer">
            <span>{recording.sections.length} разделов</span>
            <span>Dictum AI</span>
          </div>
        </section>
        <aside className="output-panel" aria-label="Настройки вывода">
          <h2>Формат вставки</h2>
          <p>Изменения сразу видны в превью.</p>
          <div className="output-options">
            <label className="output-option">
              <span>
                <strong>С заголовками</strong>
                <small>Названия разделов в тексте</small>
              </span>
              <input
                type="checkbox"
                checked={options.headings}
                onChange={(event) =>
                  updateOptions({ headings: event.target.checked })
                }
              />
            </label>
            <label
              className={`output-option ${!options.headings ? "option-disabled" : ""}`}
            >
              <span>
                <strong>Жирные заголовки</strong>
                <small>
                  {options.headings
                    ? "Выделение названий разделов"
                    : "Включите «С заголовками»"}
                </small>
              </span>
              <input
                type="checkbox"
                disabled={!options.headings}
                checked={options.headings && options.bold}
                onChange={(event) =>
                  updateOptions({ bold: event.target.checked })
                }
              />
            </label>
            <label className="output-option">
              <span>
                <strong>По отдельности</strong>
                <small>Каждый раздел в своё поле</small>
              </span>
              <input
                type="checkbox"
                checked={options.separate}
                onChange={(event) =>
                  updateOptions({ separate: event.target.checked })
                }
              />
            </label>
          </div>
          <div className="output-hint">
            <Icon name={options.separate ? "copy" : "document"} />
            <p>
              {options.separate
                ? "Копируйте разделы кнопками справа от текста и вставляйте в отдельные поля."
                : "Все разделы объединены для вставки в одно поле."}
            </p>
          </div>
        </aside>
      </div>
      <div className="report-actions">
        <p>Проверьте текст перед использованием.</p>
        <CopyButton sections={recording.sections} options={options} all />
      </div>
    </>
  );
}

export function RecordingDetail({ userId }: { userId: string }) {
  const { id } = useParams();
  const { recordings, loading, error, refresh } = useJobs(id);
  const recording = recordings.find((item) => item.id === id);
  return (
    <div className="page-content report-page">
      <PageHeading
        title={
          recording?.title ||
          (loading ? "Загружаем протокол" : "Запись не найдена")
        }
        description={
          recording ? formatDate(recording.createdAt, true) : undefined
        }
        back="/history"
        backLabel="История записей"
      />
      {error ? (
        <>
          <FormError message={error} />
          <button className="button button-secondary" onClick={refresh}>
            Попробовать ещё раз
          </button>
        </>
      ) : loading ? (
        <p role="status">Загружаем протокол…</p>
      ) : !recording ? (
        <EmptyState
          title="Такой записи нет"
          description="Вернитесь в историю и выберите другую консультацию."
          to="/history"
          action="К истории"
        />
      ) : recording.status !== "done" ? (
        <EmptyState
          title={
            recording.status === "processing"
              ? "Консультативный лист готовится"
              : "Не удалось обработать запись"
          }
          description={
            recording.status === "processing"
              ? "Запись обрабатывается. Страница обновится автоматически."
              : "Можно вернуться в историю или начать новую консультацию."
          }
          to="/history"
          action="К истории"
        />
      ) : (
        <ReportView key={recording.id} recording={recording} userId={userId} />
      )}
    </div>
  );
}
