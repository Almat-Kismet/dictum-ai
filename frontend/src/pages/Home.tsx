import { Brand, Icon } from "../components/Icon";
import { FormError } from "../components/Fields";
import { useAction } from "../hooks/useAction";

export function Home({ onLogout }: { onLogout: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <div className="home">
      <header className="home-header">
        <Brand />
        <button
          className="logout-button"
          disabled={busy}
          onClick={() => void run(onLogout)}
        >
          <Icon name="logout" />
          {busy ? "Выходим…" : "Выйти"}
        </button>
      </header>
      <main className="home-content">
        <span className="eyebrow">
          <span className="status-dot" /> ВЫ ВОШЛИ В АККАУНТ
        </span>
        <h1>
          Добро пожаловать
          <br />в Dictum AI
        </h1>
        <p>Меньше рутины. Больше времени для пациента.</p>
        <section className="coming-soon">
          <span className="coming-icon">
            <Icon name="document" />
          </span>
          <span className="section-kicker">СКОРО ЗДЕСЬ</span>
          <h2>Ваше рабочее пространство</h2>
          <p>
            Мы готовим историю консультаций, запись приёма
            <br className="desktop-break" /> и ваши шаблоны. Авторизация уже
            работает.
          </p>
          <span className="soon-tag">Раздел в разработке</span>
        </section>
        <FormError message={error} />
      </main>
      <footer className="home-footer">
        © {new Date().getFullYear()} Dictum AI · Медицинский скрайбинг
      </footer>
    </div>
  );
}
