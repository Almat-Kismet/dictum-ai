import type { Page } from "@playwright/test";
import type { Template } from "../src/templates/api";

export const exampleTemplate: Template = {
  id: "example-account",
  name: "Первичный приём (пример)",
  prompt:
    "Составь протокол консультации. Жалобы:\n\nШағымдары:\n\nChief Complaint:",
  created_at: "2026-11-29T09:00:00Z",
  updated_at: "2026-11-29T09:00:00Z",
};

// This mock is server state: navigation and reload never reset its contents.
export async function mockTemplates(page: Page, initial = [exampleTemplate]) {
  const records = initial.map((template) => ({ ...template }));
  await page.route("**/api/templates**", async (route) => {
    const request = route.request();
    const id = decodeURIComponent(
      new URL(request.url()).pathname.split("/templates/")[1] || "",
    );
    const index = records.findIndex((item) => item.id === id);
    if (request.method() === "GET") {
      if (!id) return route.fulfill({ json: records });
      return index >= 0
        ? route.fulfill({ json: records[index] })
        : route.fulfill({ status: 404, json: { detail: "Шаблон не найден" } });
    }
    if (request.method() === "DELETE") {
      if (index < 0)
        return route.fulfill({
          status: 404,
          json: { detail: "Шаблон не найден" },
        });
      records.splice(index, 1);
      return route.fulfill({ json: { status: "template_deleted" } });
    }
    if (request.method() === "PUT" && index < 0)
      return route.fulfill({
        status: 404,
        json: { detail: "Шаблон не найден" },
      });
    const input = request.postDataJSON() as Pick<Template, "name" | "prompt">;
    const saved: Template = {
      ...input,
      id: id || crypto.randomUUID(),
      created_at:
        index >= 0 ? records[index].created_at : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (index >= 0) records.splice(index, 1);
    records.unshift(saved);
    return route.fulfill({ status: id ? 200 : 201, json: saved });
  });
  return records;
}
