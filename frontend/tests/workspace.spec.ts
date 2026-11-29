import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function authenticate(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user_id: "demo-doctor", is_temporary_password: false },
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await authenticate(page);
});

test("consent gates the simulated microphone and resets for each visit", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/"))
      requests.push(new URL(request.url()).pathname);
  });
  await page.addInitScript(() => {
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = () => {
        throw new Error("Microphone must not be accessed in demo");
      };
  });
  await page.clock.install();
  await page.goto("/");
  const consent = page.getByRole("checkbox", { name: /Я получил/ });
  await expect(consent).not.toBeChecked();
  await expect(consent).toHaveAccessibleName(
    "Я получил (-a) письменное информированное согласие пациента на обработку его данных через веб-сервис Dictum AI",
  );
  await expect(
    page.getByRole("button", { name: "Начать запись", exact: true }),
  ).toBeDisabled();
  await consent.check();
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await page.clock.fastForward(5000);
  await expect(page.getByRole("status")).toContainText("00:05");
  await page
    .getByRole("button", { name: "Завершить демонстрацию записи" })
    .click();
  await expect(
    page.getByText("Аудио не записывалось.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Начать новый приём" }).click();
  await expect(consent).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: "Начать запись", exact: true }),
  ).toBeDisabled();
  await consent.check();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "История", exact: true })
    .click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Запись", exact: true })
    .click();
  await expect(consent).not.toBeChecked();
  expect(requests.every((path) => path === "/api/auth/me")).toBe(true);
});

test("authenticated deep links survive reload and browser navigation", async ({
  page,
}) => {
  await page.goto("/history/consultation-1");
  await expect(
    page.getByRole("heading", { name: "Первичная консультация", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("link", { name: "История", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(page).toHaveURL("/history/consultation-1");
  await expect(
    page.getByRole("region", { name: "Превью консультативного листа" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "История записей", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "История записей", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/history/consultation-1");
});

test("output switches update preview and section copy controls immediately", async ({
  page,
}) => {
  await page.goto("/history/consultation-1");
  const preview = page.getByRole("region", {
    name: "Превью консультативного листа",
  });
  await expect(
    preview.getByRole("heading", { name: "Жалобы", exact: true }),
  ).toHaveCSS("font-weight", "650");
  await expect(
    page.getByRole("button", { name: /Копировать раздел/ }),
  ).toHaveCount(0);
  await page.getByRole("checkbox", { name: /Жирные заголовки/ }).uncheck();
  await expect(
    preview.getByRole("heading", { name: "Жалобы", exact: true }),
  ).toHaveCSS("font-weight", "400");
  await page.getByRole("checkbox", { name: /С заголовками/ }).uncheck();
  await expect(
    page.getByRole("checkbox", { name: /Жирные заголовки/ }),
  ).toBeDisabled();
  await expect(preview.getByRole("heading")).toHaveCount(0);
  await expect(preview).toContainText("На периодическую головную боль");
  await page.getByRole("checkbox", { name: /По отдельности/ }).check();
  await expect(
    page.getByRole("button", { name: /Копировать раздел/ }),
  ).toHaveCount(5);
  await expect(preview.locator(".report-section").nth(1)).toHaveCSS(
    "border-top-style",
    "solid",
  );
  await page.getByRole("checkbox", { name: /По отдельности/ }).uncheck();
  await expect(
    page.getByRole("button", { name: /Копировать раздел/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Копировать все секции" }),
  ).toBeVisible();
});

test("copy sends formatted and plain text, respects headings and section boundaries", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const copied: Record<string, string> = {};
    Object.defineProperty(window, "copiedReport", { value: copied });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        write: async (items: ClipboardItem[]) => {
          for (const type of items[0].types)
            copied[type] = await (await items[0].getType(type)).text();
        },
        writeText: async (text: string) => {
          copied["text/plain"] = text;
        },
      },
    });
  });
  const clipboard = () =>
    page.evaluate(
      () =>
        (window as unknown as { copiedReport: Record<string, string> })
          .copiedReport,
    );
  await page.goto("/history/consultation-1");
  await page.getByRole("button", { name: "Копировать все секции" }).click();
  await expect(
    page.getByText("Текст в буфере обмена.", { exact: true }),
  ).toBeVisible();
  let copied = await clipboard();
  expect(copied["text/plain"]).toContain(
    "Жалобы\nНа периодическую головную боль",
  );
  expect(copied["text/plain"]).toContain("Анамнез\nСо слов пациента");
  expect(copied["text/html"]).toContain("<strong>Жалобы</strong>");
  await page.getByRole("checkbox", { name: /Жирные заголовки/ }).uncheck();
  await page.getByRole("button", { name: "Копировать все секции" }).click();
  await expect
    .poll(async () => (await clipboard())["text/html"])
    .not.toContain("<strong>");
  await page.getByRole("checkbox", { name: /С заголовками/ }).uncheck();
  await page.getByRole("checkbox", { name: /По отдельности/ }).check();
  await page
    .getByRole("button", { name: "Копировать раздел «Жалобы»", exact: true })
    .click();
  await expect
    .poll(async () => (await clipboard())["text/plain"])
    .toBe(
      "На периодическую головную боль, повышенную утомляемость и нарушение сна.",
    );
  copied = await clipboard();
  expect(copied["text/html"]).not.toContain("Жалобы");
  expect(copied["text/plain"]).not.toContain("Анамнез");
});

test("clipboard failure is visible and retryable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        write: async () => {
          throw new Error("Denied");
        },
        writeText: async () => {
          throw new Error("Denied");
        },
      },
    });
  });
  await page.goto("/history/consultation-1");
  const copy = page.getByRole("button", { name: "Копировать все секции" });
  await copy.click();
  await expect(page.getByText(/Не удалось скопировать/)).toBeVisible();
  await expect(copy).toBeEnabled();
});

test("templates can be created, edited and navigated without server persistence", async ({
  page,
}) => {
  await page.goto("/settings/templates");
  await page.getByRole("link", { name: "Создать шаблон", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Без названия", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Опишите требования");
  await page.getByLabel("Название шаблона", { exact: true }).fill("Мой шаблон");
  await page
    .getByLabel("Инструкция для консультативного листа", { exact: true })
    .fill("Жалобы и рекомендации. Только факты из записи.");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page).toHaveURL("/settings/templates");
  await page.getByRole("link", { name: "Мой шаблон", exact: true }).click();
  await expect(
    page.getByLabel("Инструкция для консультативного листа", { exact: true }),
  ).toHaveValue("Жалобы и рекомендации. Только факты из записи.");
  await page
    .getByLabel("Название шаблона", { exact: true })
    .fill("Изменённый шаблон");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "История", exact: true })
    .click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Настройки", exact: true })
    .click();
  await page.getByRole("link", { name: /Мои шаблоны/ }).click();
  await expect(
    page.getByRole("link", { name: "Изменённый шаблон", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Изменённый шаблон", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Консультация терапевта", exact: true }),
  ).toBeVisible();
});

test("missing, processing and error screens provide a way back", async ({
  page,
}) => {
  const cases = [
    ["/history/missing", "Такой записи нет"],
    ["/history/consultation-3", "Консультативный лист готовится"],
    ["/history/consultation-4", "Не удалось обработать запись"],
    ["/settings/templates/missing", "Такого шаблона нет"],
    ["/missing", "Страница не найдена"],
  ];
  for (const [path, heading] of cases) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("link").last()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Копировать все секции" }),
    ).toHaveCount(0);
  }
});

test("screens fit the viewport and navigation never covers the add button", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const screens = [
    ["/", "Запись приёма", "recording"],
    ["/history", "История записей", "history"],
    ["/history/consultation-1", "Первичная консультация", "report"],
    ["/settings", "Настройки", "settings"],
    ["/settings/templates", "Мои шаблоны", "templates"],
    ["/settings/templates/new", "Без названия", "template-new"],
    ["/settings/templates/general", "Консультация терапевта", "template-edit"],
  ];
  for (const [path, heading, image] of screens) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`${image}.png`),
      fullPage: true,
      scale: "css",
    });
  }
  await page.goto("/settings/templates");
  const add = await page
    .getByRole("link", { name: "Создать шаблон", exact: true })
    .boundingBox();
  const nav = await page.getByRole("navigation").boundingBox();
  if (testInfo.project.name === "mobile")
    expect(add!.y + add!.height).toBeLessThan(nav!.y);
  await page.goto("/history/consultation-1");
  await page.getByRole("checkbox", { name: /По отдельности/ }).check();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("report-separated.png"),
    fullPage: true,
    scale: "css",
  });
  expect(errors).toEqual([]);
});

test("compact phones keep consent above navigation; tablet layouts do not overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  const consent = await page.locator(".consent-card").boundingBox();
  const nav = await page.getByRole("navigation").boundingBox();
  expect(consent!.y + consent!.height).toBeLessThan(nav!.y);
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [
      "/history/consultation-1",
      "/settings/templates",
      "/settings/templates/new",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (path === "/history/consultation-1")
        await page.getByRole("checkbox", { name: /По отдельности/ }).check();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("direct links cannot bypass login or mandatory password change", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, json: { detail: "Not authenticated" } }),
  );
  await page.goto("/history/consultation-1");
  await expect(page).toHaveURL("/login");
  await expect(
    page.getByRole("heading", { name: "Войдите в Dictum AI" }),
  ).toBeVisible();
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user_id: "demo-doctor", is_temporary_password: true },
    }),
  );
  await page.goto("/settings/templates/new");
  await expect(page).toHaveURL("/change-password");
  await expect(
    page.getByRole("heading", { name: "Задайте новый пароль" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});
