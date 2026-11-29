import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { PageHeading } from "../workspace/components";
import { useDemo } from "../workspace/DemoContext";
import { useRecording } from "../recording/RecordingContext";
import { Waveform } from "../recording/Waveform";

export function Home() {
  const recording = useRecording();
  const { phase, seconds, consent, message, progress, label } = recording;
  const { templates } = useDemo();
  const [templateId, setTemplateId] = useState("general");
  const active = phase === "recording" || phase === "paused";
  const processing =
    phase === "uploading" || phase === "processing" || phase === "stopping";
  const title = recording.restoring
    ? "Восстанавливаем консультацию"
    : phase === "idle"
      ? "Начните с разговора"
      : phase === "requesting"
        ? "Подключаем микрофон"
        : phase === "recording"
          ? "Приём идёт"
          : phase === "paused"
            ? "Запись на паузе"
            : phase === "done"
              ? "Протокол готов"
              : phase === "error"
                ? "Не удалось завершить консультацию"
                : phase === "uploading"
                  ? "Отправляем запись"
                  : "Готовим протокол";
  const discard = () => {
    if (
      window.confirm("Удалить аудиозапись? Восстановить её будет невозможно.")
    )
      void recording.discard();
  };
  return (
    <div className="recording-page">
      <PageHeading title="Запись приёма" />
      <section
        className={`recorder recorder-${phase}`}
        aria-label="Запись консультации"
      >
        <div
          className={`recorder-intro ${phase === "idle" ? "recorder-idle" : ""}`}
        >
          <span className="eyebrow">КОНСУЛЬТАЦИЯ</span>
          <h2 aria-live="polite">{title}</h2>
          <p>
            {phase === "idle"
              ? "Подтвердите согласие пациента и нажмите на микрофон."
              : phase === "recording"
                ? "Запись с микрофона включена."
                : phase === "paused"
                  ? "Продолжите разговор или отправьте запись на обработку."
                  : phase === "done"
                    ? "Откройте протокол и проверьте его перед использованием."
                    : processing
                      ? "Вы можете перейти в историю. Обработка продолжится."
                      : ""}
          </p>
        </div>
        {import.meta.env.VITE_DEMO_MODE === "true" && (
          <p className="recorder-footnote">
            Локальное демо: микрофон работает, аудио не передаётся в ИИ.
            Протокол — пример.
          </p>
        )}
        {(phase === "idle" || phase === "requesting") && (
          <>
            <div className="mic-orbit">
              <button
                className="mic-button"
                aria-label="Начать запись"
                aria-describedby="recording-consent"
                disabled={!consent || recording.restoring || phase !== "idle"}
                onClick={() =>
                  void recording.start(
                    templates.find((item) => item.id === templateId)?.prompt ??
                      templates[0]?.prompt ??
                      "Составь протокол консультации по разделам: жалобы, анамнез, объективный статус, заключение, рекомендации.",
                  )
                }
              >
                {phase === "requesting" ? (
                  <span className="spinner" />
                ) : (
                  <Icon name="mic" />
                )}
              </button>
            </div>
            <div className="recorder-status" role="status">
              {consent
                ? "Всё готово к началу"
                : "Ожидаем подтверждения согласия"}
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
                value={templateId}
                disabled={phase !== "idle"}
                onChange={(event) => setTemplateId(event.target.value)}
              >
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {active && (
          <>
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
            <Waveform
              analyser={recording.analyser}
              active={phase === "recording"}
            />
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
          </>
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
              <p className="recorder-footnote">
                Прогресс оценивается по этапам обработки.
              </p>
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
        {message && (
          <p
            className={`recorder-message ${phase === "error" ? "recorder-error" : ""}`}
            role={phase === "error" || phase === "idle" ? "alert" : "status"}
          >
            {message}
          </p>
        )}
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
