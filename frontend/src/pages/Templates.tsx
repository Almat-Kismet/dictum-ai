import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useTemplates } from "../templates/TemplateContext";
import { TemplateStatus } from "../templates/TemplateStatus";
import { EmptyState, PageHeading } from "../workspace/components";
import { formatDate } from "../workspace/demo";

export function Templates() {
  const { templates, loading, error } = useTemplates();
  const location = useLocation();
  const navigate = useNavigate();
  const [saved] = useState(Boolean(location.state?.saved));
  useEffect(() => {
    if (location.state?.saved)
      void navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);
  return (
    <div className="page-content templates-page">
      <PageHeading
        title="Мои шаблоны"
        description="Задайте структуру и требования к консультативному листу."
        back="/settings"
        backLabel="Настройки"
      />
      {saved && (
        <p className="template-saved" role="status">
          <Icon name="check" />
          Шаблон сохранён.
        </p>
      )}
      <TemplateStatus />
      {!loading &&
        !error &&
        (templates.length ? (
          <div className="templates-table-wrap">
            <table className="templates-table">
              <thead>
                <tr>
                  <th scope="col">Название шаблона</th>
                  <th scope="col">Дата изменения</th>
                  <th scope="col">
                    <span className="visually-hidden">Открыть</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.id}>
                    <td>
                      <Link to={`/settings/templates/${template.id}`}>
                        <span className="list-icon">
                          <Icon name="document" />
                        </span>
                        <span>{template.name}</span>
                      </Link>
                    </td>
                    <td>
                      <time dateTime={template.updated_at}>
                        {formatDate(template.updated_at)}
                      </time>
                    </td>
                    <td>
                      <Icon name="chevron" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Шаблонов пока нет"
            description="Создайте первый шаблон для своих консультаций."
            to="/settings/templates/new"
            action="Создать шаблон"
          />
        ))}
      <Link
        className="add-template"
        to="/settings/templates/new"
        aria-label="Создать шаблон"
      >
        <Icon name="plus" />
      </Link>
    </div>
  );
}
