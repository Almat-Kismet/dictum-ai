import { request } from "../auth/api";

export interface Template {
  id: string;
  name: string;
  prompt: string;
  created_at: string;
  updated_at: string;
}

export type TemplateInput = Pick<Template, "name" | "prompt">;

function isTemplate(data: Record<string, unknown>): boolean {
  return (
    typeof data.id === "string" &&
    data.id.length > 0 &&
    typeof data.name === "string" &&
    typeof data.prompt === "string" &&
    typeof data.created_at === "string" &&
    Number.isFinite(Date.parse(data.created_at)) &&
    typeof data.updated_at === "string" &&
    Number.isFinite(Date.parse(data.updated_at))
  );
}

export const templatesApi = {
  list: (signal: AbortSignal) =>
    request<Template[]>(
      "/templates",
      { signal },
      (data) =>
        Array.isArray(data) &&
        data.every(
          (item: unknown) =>
            !!item &&
            typeof item === "object" &&
            isTemplate(item as Record<string, unknown>),
        ),
    ),
  save: (input: TemplateInput, id?: string) =>
    request<Template>(
      id ? `/templates/${encodeURIComponent(id)}` : "/templates",
      {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      isTemplate,
    ),
  remove: (id: string) =>
    request(
      `/templates/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      (data) => data.status === "template_deleted",
    ),
};
