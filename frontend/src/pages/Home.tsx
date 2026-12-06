import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useTemplates } from "../templates/TemplateContext";
import { TemplateStatus } from "../templates/TemplateStatus";
import { useRecording } from "../recording/RecordingContext";
import { Waveform } from "../recording/Waveform";

const phaseAnnouncements = {
  recording: "Приём идёт",
  paused: "Запись на паузе",
  processing: "Готовим протокол",
  done: "Протокол готов",
} as const;

const phaseHeadings = {
  requesting: "Подключаем микрофон",
  uploading: "Отправляем запись",
  error: "Не удалось завершить консультацию",
} as const;

export function Home() {
  const recording = useRecording();
  const { phase, seconds, consent, message, progress, label } = recording;
  const {
    templates,
    loading: templatesLoading,
    error: templatesError,
  } = useTemplates();
  const [templateId, setTemplateId] = useState("");
  const selectedTemplate =
    templates.find((item) => item.id === templateId) ?? templates[0];
  const active = phase === "recording" || phase === "paused";
  const processing =
    phase === "uploading" || phase === "processing" || phase === "stopping";
  const title = recording.restoring
    ? "Восстанавливаем консультацию"
    : phase === "requesting" || phase === "uploading" || phase === "error"
      ? phaseHeadings[phase]
      : "";
  const announcement =
    active || phase === "processing" || phase === "done"
      ? phaseAnnouncements[phase]
      : "";
  const discard = () => {
    if (
      window.confirm("Удалить аудиозапись? Восстановить её будет невозможно.")
    )
      void recording.discard();
  };
  const demoNote = import.meta.env.VITE_DEMO_MODE === "true" && (
    <p className="recorder-footnote">
      Локальное демо: микрофон работает, аудио не передаётся в ИИ. Протокол —
      пример.
    </p>
  );
  const feedback = message && (
    <p
      className={`recorder-message ${phase === "error" ? "recorder-error" : ""}`}
      role={phase === "error" || phase === "idle" ? "alert" : "status"}
    >
      {message}
    </p>
  );
  return (
    <div className="recording-page">
      <h1 className="visually-hidden">Запись приёма</h1>
      <section
        className={`recorder recorder-${phase}`}
        aria-label="Запись консультации"
      >
        <span className="visually-hidden" role="status">
          {announcement}
        </span>
        {title && (
          <div className="recorder-intro">
            <h2 aria-live="polite">{title}</h2>
          </div>
        )}
        {!active && demoNote}
        {(phase === "idle" || phase === "requesting") && (
          <>
            <div className="mic-orbit">
              <button
                className="mic-button"
                aria-label="Начать запись"
                aria-describedby="recording-consent"
                disabled={
                  !consent ||
                  recording.restoring ||
                  phase !== "idle" ||
                  templatesLoading ||
                  !!templatesError ||
                  !selectedTemplate
                }
                onClick={() => {
                  if (selectedTemplate && !templatesLoading && !templatesError)
                    void recording.start(selectedTemplate.prompt);
                }}
              >
                {phase === "requesting" ? (
                  <span className="spinner" />
                ) : (
                  <Icon name="mic" />
                )}
              </button>
            </div>
            <label className={`consent-card ${consent ? "is-checked" : ""}`}>
              <input
                type="checkbox"
                checked={consent}
                disabled={phase !== "idle" || recording.restoring}
                onChange={(event) => recording.setConsent(event.target.checked)}
              />
              <span id="recording-consent">
                Я получил (-a) письменное информированное согласие пациента на
                обработку его данных через веб-сервис Dictum AI
              </span>
            </label>
            <label className="recorder-template">
              Шаблон протокола
              <select
                value={selectedTemplate?.id ?? ""}
                disabled={
                  phase !== "idle" ||
                  templatesLoading ||
                  !!templatesError ||
                  !selectedTemplate
                }
                onChange={(event) => setTemplateId(event.target.value)}
              >
                {!selectedTemplate && (
                  <option value="">
                    {templatesLoading
                      ? "Загружаем шаблоны…"
                      : "Нет доступных шаблонов"}
                  </option>
                )}
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </label>
            <TemplateStatus />
            {!templatesLoading && !templatesError && !templates.length && (
              <p className="recorder-footnote">
                Для начала записи{" "}
                <Link to="/settings/templates/new">
                  создайте шаблон протокола
                </Link>
                .
              </p>
            )}
          </>
        )}
        {active && (
          <div className="recorder-session">
            <div className="recorder-session-top">
              <div
                className={`consultation-timer ${seconds >= 3300 ? "timer-danger" : seconds >= 3000 ? "timer-warning" : ""}`}
                role="timer"
                aria-label="Длительность записи"
              >
                <span
                  className={`recording-dot ${phase === "paused" ? "dot-paused" : ""}`}
                />
                {String(Math.floor(seconds / 60)).padStart(2, "0")}:
                {String(seconds % 60).padStart(2, "0")}
              </div>
              {demoNote}
            </div>
            <Waveform
              analyser={recording.analyser}
              active={phase === "recording"}
            />
            <div className="recorder-session-actions">
              {seconds >= 3000 && (
                <p
                  className={`duration-warning ${seconds >= 3300 ? "timer-danger" : "timer-warning"}`}
                  role="status"
                >
                  {seconds >= 3300
                    ? "Рекомендуем завершить запись в ближайшее время."
                    : "Запись длится более 50 минут."}{" "}
                  Лимит — 60 минут.
                </p>
              )}
              <div className="recorder-controls">
                <button
                  className="button button-secondary"
                  onClick={
                    phase === "paused" ? recording.resume : recording.pause
                  }
                  disabled={phase === "paused" && !recording.canResume}
                >
                  <Icon name={phase === "paused" ? "play" : "pause"} />
                  {phase === "paused" ? "Продолжить" : "Пауза"}
                </button>
                <button
                  className="button button-primary"
                  onClick={() => void recording.send()}
                >
                  <Icon name="send" />
                  Отправить
                </button>
                <button className="button button-delete" onClick={discard}>
                  <Icon name="trash" />
                  Удалить
                </button>
              </div>
              {feedback}
            </div>
          </div>
        )}
        {processing && (
          <>
            <div className="thinking-animation" aria-hidden="true">
              <span />
              <span />
              <span />
              <Icon name="wave" />
            </div>
            <div className="processing-progress">
              <div className="progress-caption">
                <span role="status">{label || "Завершаем запись"}</span>
                <strong>{progress}%</strong>
              </div>
              <div
                className="progress-track"
                role="progressbar"
                aria-label="Обработка записи"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                aria-valuetext={`${progress}%, ${label}`}
              >
                <span style={{ width: `${progress}%` }} />
              </div>
            </div>
          </>
        )}
        {phase === "done" && (
          <>
            <div className="success-animation" aria-hidden="true">
              <Icon name="check" />
            </div>
            <div className="recorder-finish-actions">
              <Link
                className="button button-primary"
                to={`/history/${recording.jobId}`}
              >
                <Icon name="document" />
                Открыть протокол приёма
              </Link>
              <button
                className="button button-secondary"
                onClick={recording.reset}
              >
                <Icon name="plus" />
                Начать новую консультацию
              </button>
            </div>
          </>
        )}
        {!active && feedback}
        {phase === "error" && (
          <div className="recorder-finish-actions">
            {recording.canRetry && (
              <button
                className="button button-primary"
                onClick={recording.retry}
              >
                Попробовать ещё раз
              </button>
            )}
            <button
              className="button button-secondary"
              onClick={recording.canRetry ? discard : recording.reset}
            >
              Начать новую консультацию
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
