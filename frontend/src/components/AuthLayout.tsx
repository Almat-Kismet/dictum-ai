import type { ReactNode } from "react";
import { Brand, Icon } from "./Icon";

export function AuthLayout({
  children,
  step = 1,
}: {
  children: ReactNode;
  step?: number;
}) {
  return (
    <main className="auth-layout">
      <aside className="story-panel" aria-label="О Dictum AI">
        <Brand />
        <div className="story-body">
          <span className="eyebrow">
            <span className="status-dot" /> ДЛЯ ТЕХ, КТО ЛЕЧИТ
          </span>
          <h1>
            Больше внимания
            <br />
            пациенту.
            <br />
            <span>Меньше рутины.</span>
          </h1>
          <p className="story-description">
            Вы ведёте консультацию.
            <br />
            Dictum AI помогает с медицинской документацией.
          </p>
          <div className="consultation-art" aria-hidden="true">
            <div className="art-orbit orbit-one" />
            <div className="art-orbit orbit-two" />
            <div className="audio-disc">
              {[
                12, 23, 38, 26, 50, 68, 42, 58, 80, 56, 34, 62, 46, 28, 40, 22,
                12,
              ].map((height, i) => (
                <i key={i} style={{ height }} />
              ))}
            </div>
            <div className="art-note">
              <span className="note-icon">
                <Icon name="document" />
              </span>
              <div>
                <strong>Слова становятся структурой</strong>
                <span>Консультативный лист · Dictum AI</span>
              </div>
              <span className="note-check">
                <Icon name="check" />
              </span>
            </div>
          </div>
        </div>
        <div className="story-footer">
          <Icon name="shield" />
          <span>Технологии в помощь врачу</span>
          <span className="footer-year">DICTUM AI</span>
        </div>
      </aside>
      <section className="form-panel">
        <div className="mobile-brand">
          <Brand />
        </div>
        <div className="form-topline">
          <span>Личный кабинет врача</span>
          <span className="private-label">
            <Icon name="lock" /> Защищённый вход
          </span>
        </div>
        <div className="form-content">
          <div className="steps" aria-label={`Шаг ${step} из 2`}>
            <span className={step === 1 ? "step active" : "step done"}>
              {step > 1 ? <Icon name="check" /> : "1"}
            </span>
            <span className={step === 1 ? "step-label current" : "step-label"}>
              Аккаунт
            </span>
            <span className="step-line" />
            <span className={step >= 2 ? "step active" : "step"}>2</span>
            <span className={step >= 2 ? "step-label current" : "step-label"}>
              Подтверждение
            </span>
          </div>
          {children}
        </div>
        <footer className="form-footer">
          <span>© {new Date().getFullYear()} Dictum AI</span>
          <span>Медицинский скрайбинг</span>
        </footer>
      </section>
    </main>
  );
}
