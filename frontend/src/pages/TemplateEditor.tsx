import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useDemo } from "../workspace/DemoContext";
import type { Template } from "../workspace/demo";
import { DemoNote, EmptyState, PageHeading } from "../workspace/components";
import { FormError } from "../components/Fields";

function Editor({ template }: { template?: Template }) {
  const [name, setName] = useState(template?.name || "Без названия");
  const [prompt, setPrompt] = useState(template?.prompt || "");
  const [error, setError] = useState("");
  const { saveTemplate } = useDemo();
  const navigate = useNavigate();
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
          if (!prompt.trim()) {
            setError("Опишите требования к консультативному листу.");
            return;
          }
          saveTemplate({
            id: template?.id || crypto.randomUUID(),
            name: name.trim() || "Без названия",
            prompt: prompt.trim(),
            updatedAt: new Date().toISOString(),
          });
          void navigate("/settings/templates", { state: { saved: true } });
        }}
      >
        <div className="editor-name">
          <label htmlFor="template-name">Название шаблона</label>
          <input
            id="template-name"
            value={name}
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
            maxLength={15000}
            aria-describedby="prompt-hint"
            aria-invalid={!!error}
            placeholder="Например: составь консультативный лист с разделами «Жалобы», «Анамнез», «Объективный статус», «Рекомендации»…"
            onChange={(event) => {
              setPrompt(event.target.value);
              setError("");
            }}
          />
        </div>
        <FormError message={error} />
        <div className="editor-actions">
          <DemoNote>Сохранится в демо до перезагрузки страницы.</DemoNote>
          <button className="button button-primary" type="submit">
            <Icon name="check" />
            Сохранить
          </button>
        </div>
      </form>
    </>
  );
}

export function TemplateEditor() {
  const { id } = useParams();
  const { templates } = useDemo();
  const template = templates.find((item) => item.id === id);
  return (
    <div className="page-content editor-page">
      {id && !template ? (
        <>
          <PageHeading
            title="Шаблон не найден"
            back="/settings/templates"
            backLabel="Мои шаблоны"
          />
          <EmptyState
            title="Такого шаблона нет"
            description="Возможно, демонстрационные данные сбросились после перезагрузки страницы."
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
