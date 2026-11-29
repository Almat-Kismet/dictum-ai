import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { PageHeading } from "../workspace/components";

export function Home() {
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<"idle" | "recording" | "finished">("idle");
  const [startedAt, setStartedAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (phase !== "recording") return;
    const id = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      250,
    );
    return () => window.clearInterval(id);
  }, [phase, startedAt]);

  return (
    <div className="recording-page">
      <PageHeading title="Запись приёма" />
      <section className="recorder" aria-label="Запись консультации">
        <div
          className={`recorder-intro ${phase === "idle" ? "recorder-idle" : ""}`}
        >
          <span className="eyebrow">КОНСУЛЬТАЦИЯ</span>
          <h2>
            {phase === "recording"
              ? "Приём идёт"
              : phase === "finished"
                ? "Демонстрация завершена"
                : "Начните с разговора"}
          </h2>
          <p>
            {phase === "recording"
              ? "Демонстрация записи. Микрофон не используется."
              : phase === "finished"
                ? "Аудио не записывалось. Посмотрите пример готового листа."
                : "Подтвердите согласие пациента и нажмите на микрофон."}
          </p>
        </div>
        <div
          className={`mic-orbit ${phase === "recording" ? "is-recording" : ""}`}
        >
          <button
            className="mic-button"
            aria-label={
              phase === "recording"
                ? "Завершить демонстрацию записи"
                : phase === "finished"
                  ? "Начать новый приём"
                  : "Начать запись"
            }
            disabled={phase === "idle" && !consent}
            aria-describedby="recording-consent recording-demo-note"
            onClick={() => {
              if (phase === "recording") {
                setPhase("finished");
                setConsent(false);
              } else if (phase === "finished") {
                setPhase("idle");
                setSeconds(0);
              } else if (consent) {
                setStartedAt(Date.now());
                setSeconds(0);
                setPhase("recording");
              }
            }}
          >
            <Icon
              name={
                phase === "recording"
                  ? "stop"
                  : phase === "finished"
                    ? "plus"
                    : "mic"
              }
            />
          </button>
        </div>
        <div className="recorder-status" role="status">
          {phase === "recording" ? (
            <>
              <span className="recording-dot" />
              <span className="recording-timer">
                {String(Math.floor(seconds / 60)).padStart(2, "0")}:
                {String(seconds % 60).padStart(2, "0")}
              </span>
              <span>Нажмите, чтобы завершить</span>
            </>
          ) : phase === "finished" ? (
            <Link className="inline-link" to="/history/consultation-1">
              Посмотреть пример листа
              <Icon name="arrow" />
            </Link>
          ) : (
            <span>
              {consent
                ? "Всё готово к началу"
                : "Ожидаем подтверждения согласия"}
            </span>
          )}
        </div>
        <label className={`consent-card ${consent ? "is-checked" : ""}`}>
          <input
            type="checkbox"
            checked={consent}
            disabled={phase !== "idle"}
            onChange={(event) => setConsent(event.target.checked)}
          />
          <span id="recording-consent">
            Я получил (-a) письменное информированное согласие пациента на
            обработку его данных через веб-сервис Dictum AI
          </span>
        </label>
        <p id="recording-demo-note" className="recorder-footnote">
          Демо: микрофон не включается, аудио не отправляется.
        </p>
      </section>
    </div>
  );
}
