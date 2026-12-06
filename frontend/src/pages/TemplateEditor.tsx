import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useTemplates } from "../templates/TemplateContext";
import { TemplateStatus } from "../templates/TemplateStatus";
import type { Template } from "../templates/api";
import { EmptyState, PageHeading } from "../workspace/components";
import { useAction } from "../hooks/useAction";
import { FormError } from "../components/Fields";

function Editor({ template }: { template?: Template }) {
  const [name, setName] = useState(template?.name || "Без названия");
  const [prompt, setPrompt] = useState(template?.prompt || "");
  const { busy, error, run, setError } = useAction();
  const { saveTemplate, deleteTemplate } = useTemplates();
  const [action, setAction] = useState<"save" | "delete">("save");
  const navigate = useNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <>
      <PageHeading
        title={name.trim() || "Без названия"}
        description={template ? "Редактирование шаблона" : "Новый шаблон"}
        back="/settings/templates"
        backLabel="Мои шаблоны"
      />
      <form
        className="template-editor"
        aria-label={template ? "Редактирование шаблона" : "Создание шаблона"}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setAction("save");
          if (!prompt.trim()) {
            setError("Опишите требования к консультативному листу.");
            return;
          }
          void run(async () => {
            await saveTemplate(
              {
                name: name.trim() || "Без названия",
                prompt,
              },
              template?.id,
            );
            if (mounted.current)
              void navigate("/settings/templates", { state: { saved: true } });
          });
        }}
      >
        <div className="editor-name">
          <label htmlFor="template-name">Название шаблона</label>
          <input
            id="template-name"
            value={name}
            disabled={busy}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            placeholder="Без названия"
          />
        </div>
        <div className="editor-prompt">
          <div className="prompt-label">
            <label htmlFor="template-prompt">
              Инструкция для консультативного листа
            </label>
            <span>{prompt.length.toLocaleString("ru-RU")} / 15 000</span>
          </div>
          <p id="prompt-hint">
            Укажите разделы, порядок и правила оформления текста.
          </p>
          <textarea
            id="template-prompt"
            value={prompt}
            disabled={busy}
            maxLength={15000}
            aria-describedby="prompt-hint"
            aria-invalid={!!error && action === "save"}
            placeholder="Например: составь консультативный лист с разделами «Жалобы», «Анамнез», «Объективный статус», «Рекомендации»…"
            onChange={(event) => {
              setPrompt(event.target.value);
              setError("");
            }}
          />
        </div>
        <FormError message={error} />
        <div className="editor-actions">
          <button
            className="button button-primary"
            type="submit"
            disabled={busy}
          >
            <Icon name="check" />
            {busy && action === "save" ? "Сохраняем…" : "Сохранить"}
          </button>
          {template && (
            <button
              className="button button-delete"
              type="button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`Удалить шаблон «${template.name}»?`))
                  return;
                void run(async () => {
                  setAction("delete");
                  await deleteTemplate(template.id);
                  if (mounted.current)
                    void navigate("/settings/templates", { replace: true });
                });
              }}
            >
              <Icon name="trash" />
              {busy && action === "delete"
                ? "Удаляем шаблон…"
                : "Удалить шаблон"}
            </button>
          )}
        </div>
      </form>
    </>
  );
}

export function TemplateEditor() {
  const { id } = useParams();
  const { templates, loading, error } = useTemplates();
  const template = templates.find((item) => item.id === id);
  return (
    <div className="page-content editor-page">
      {loading || error ? (
        <>
          <PageHeading
            title="Шаблон"
            back="/settings/templates"
            backLabel="Мои шаблоны"
          />
          <TemplateStatus />
        </>
      ) : id && !template ? (
        <>
          <PageHeading
            title="Шаблон не найден"
            back="/settings/templates"
            backLabel="Мои шаблоны"
          />
          <EmptyState
            title="Такого шаблона нет"
            description="Шаблон недоступен. Проверьте адрес или вернитесь к списку."
            to="/settings/templates"
            action="К шаблонам"
          />
        </>
      ) : (
        <Editor key={id || "new"} template={template} />
      )}
    </div>
  );
}
