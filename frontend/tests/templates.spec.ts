import { expect, test } from "@playwright/test";
import { exampleTemplate, mockTemplates } from "./templates-api";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: "doctor",
        is_temporary_password: false,
        email: "doctor@clinic.kz",
        subscription_expires_at: null,
      },
    }),
  );
  await mockTemplates(page);
});

test("a new account displays one editable example from the server", async ({
  page,
}) => {
  await page.goto("/settings/templates");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page
    .getByRole("link", { name: exampleTemplate.name, exact: true })
    .click();
  await expect(
    page.getByLabel("Инструкция для консультативного листа", { exact: true }),
  ).toHaveValue(exampleTemplate.prompt);
  await page.reload();
  await expect(
    page.getByLabel("Название шаблона", { exact: true }),
  ).toHaveValue(exampleTemplate.name);
  await expect(page.getByText(/до перезагрузки/)).toHaveCount(0);
});

test("a deep link waits for loading instead of showing a false missing template", async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/templates", async (route) => {
    await gate;
    await route.fallback();
  });
  await page.goto(`/settings/templates/${exampleTemplate.id}`);
  await expect(
    page.getByText("Загружаем шаблоны…", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Такого шаблона нет")).toHaveCount(0);
  release();
  await expect(
    page.getByLabel("Название шаблона", { exact: true }),
  ).toHaveValue(exampleTemplate.name);
});

test("an existing template can be deleted after confirmation", async ({
  page,
}) => {
  const path = `/settings/templates/${exampleTemplate.id}`;
  await page.goto(path);
  const remove = page.getByRole("button", { name: "Удалить шаблон" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.click();
  await expect(page).toHaveURL(path);
  await expect(remove).toBeEnabled();

  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(page).toHaveURL("/settings/templates");
  await expect(page.getByText("Шаблонов пока нет")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Шаблонов пока нет")).toBeVisible();
  await page.goto("/settings/templates/new");
  await expect(page.getByRole("button", { name: "Сохранить" })).toBeVisible();
  await expect(remove).toHaveCount(0);
});

test("load failures block capture and can be retried without choosing a hidden fallback", async ({
  page,
}) => {
  let failed = true;
  await page.route("**/api/templates", (route) => {
    if (!failed) return route.fallback();
    return route.fulfill({
      status: 503,
      json: { detail: "Не удалось загрузить шаблоны." },
    });
  });
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось загрузить шаблоны",
  );
  const start = page.getByRole("button", {
    name: "Начать запись",
    exact: true,
  });
  await expect(start).toBeDisabled();
  failed = false;
  await page
    .getByRole("button", { name: "Повторить загрузку шаблонов" })
    .click();
  await expect(page.getByLabel("Шаблон протокола")).toHaveValue(
    exampleTemplate.id,
  );
  await expect(start).toBeEnabled();
});

test("empty accounts can create a template and cannot start with an invisible instruction", async ({
  page,
}) => {
  await page.route("**/api/templates", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await expect(
    page.getByRole("button", { name: "Начать запись", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "создайте шаблон протокола" }),
  ).toBeVisible();
  await page.goto("/settings/templates");
  await expect(
    page.getByRole("heading", { name: "Шаблонов пока нет" }),
  ).toBeVisible();
});

test("saving waits for the server; a failed save retains the draft and allows retry", async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let saves = 0;
  await page.route("**/api/templates", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    saves++;
    if (saves > 1) return route.fallback();
    await gate;
    return route.fulfill({
      status: 503,
      json: { detail: "Не удалось сохранить шаблон." },
    });
  });
  await page.goto("/settings/templates/new");
  await page.getByLabel("Название шаблона", { exact: true }).fill("Черновик");
  const prompt = page.getByLabel("Инструкция для консультативного листа", {
    exact: true,
  });
  await prompt.fill("Жалобы:\n\nШағымдары:\n\nChief Complaint:\n");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("button", { name: "Сохраняем…" })).toBeDisabled();
  await expect(page).toHaveURL("/settings/templates/new");
  release();
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось сохранить шаблон",
  );
  await expect(prompt).toHaveValue(
    "Жалобы:\n\nШағымдары:\n\nChief Complaint:\n",
  );
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page).toHaveURL("/settings/templates");
  await expect(
    page.getByText("Шаблон сохранён.", { exact: true }),
  ).toBeVisible();
  expect(saves).toBe(2);
  await page.reload();
  await page.getByRole("link", { name: "Черновик", exact: true }).click();
  await expect(prompt).toHaveValue(
    "Жалобы:\n\nШағымдары:\n\nChief Complaint:\n",
  );
});

test("switching accounts clears the previous account's templates", async ({
  page,
}) => {
  let userId = "first";
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: userId,
        is_temporary_password: false,
        email: `${userId}@clinic.kz`,
        subscription_expires_at: null,
      },
    }),
  );
  await page.route("**/api/templates", (route) =>
    route.fulfill({
      json: [
        {
          ...exampleTemplate,
          id: userId,
          name: userId === "first" ? "Первый врач" : "Второй врач",
        },
      ],
    }),
  );
  await page.goto("/settings/templates");
  await expect(
    page.getByRole("link", { name: "Первый врач", exact: true }),
  ).toBeVisible();
  userId = "second";
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.getByRole("link", { name: "Второй врач", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Первый врач", exact: true }),
  ).toHaveCount(0);
});
