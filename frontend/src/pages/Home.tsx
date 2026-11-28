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
        <section className="coming-soon">
          <span className="coming-icon">
            <Icon name="document" />
          </span>
          <h2>Ваше рабочее пространство</h2>
          <p>Здесь появятся запись приёма, история и шаблоны.</p>
          <span className="soon-tag">Раздел в разработке</span>
        </section>
        <FormError message={error} />
      </main>
      <footer className="home-footer">
        © {new Date().getFullYear()} Dictum
      </footer>
    </div>
  );
}
