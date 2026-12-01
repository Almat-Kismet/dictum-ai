import { FormError } from "../components/Fields";
import { useTemplates } from "./TemplateContext";

export function TemplateStatus() {
  const { loading, error, reload } = useTemplates();
  if (loading) return <p role="status">Загружаем шаблоны…</p>;
  if (!error) return null;
  return (
    <div>
      <FormError message={error} />
      <button
        className="button button-secondary"
        type="button"
        onClick={reload}
      >
        Повторить загрузку шаблонов
      </button>
    </div>
  );
}
