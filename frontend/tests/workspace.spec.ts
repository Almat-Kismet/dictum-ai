import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { demoRecordings } from "../src/workspace/demo";
import { reportSections } from "../src/recording/reportSections";
import { exampleTemplate, mockTemplates } from "./templates-api";

const jsonSections = [
  {
    title: "Особенности осмотра",
    content: 'Текст с "кавычками"\nВторая строка.',
  },
  { title: "План наблюдения", content: "Повторный приём." },
];
const warning = "* Сгенерировано ИИ. Требуется проверка врачом.";

const legacySections = [
  {
    title: "Жалобы",
    content: "Простуда длится в течение месяца, вялость, слабость, усталость.",
  },
  { title: "Анамнез", content: "Не указано." },
  { title: "Объективный статус", content: "Не указано." },
  { title: "Заключение", content: "Не указано." },
  { title: "Рекомендации", content: "Не указано." },
];
const legacyWarning = `${warning}\n* Жасанды интеллектпен жасалған. Дәрігердің тексеруі қажет.`;
const legacyReport =
  legacySections
    .map((section) => `${section.title}: ${section.content}`)
    .join("\n") + `\n\n---\n${legacyWarning}`;

test("inline legacy headings become independently copyable sections", async ({
  page,
}) => {
  await page.route("**/api/status/legacy", (route) =>
    route.fulfill({ json: { status: "done", result_text: legacyReport } }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          (window as unknown as { copiedText: string }).copiedText = text;
        },
      },
    });
  });
  await page.goto("/history/legacy");
  const preview = page.getByRole("region", {
    name: "Превью консультативного листа",
  });
  await expect(preview.getByRole("heading")).toHaveCount(5);
  await expect(preview).toContainText(legacyWarning);
  await page.getByRole("checkbox", { name: /По отдельности/ }).check();
  const copied = () =>
    page.evaluate(
      () => (window as unknown as { copiedText: string }).copiedText,
    );
  for (const section of legacySections) {
    await page
      .getByRole("button", {
        name: `Копировать раздел «${section.title}»`,
        exact: true,
      })
      .click();
    await expect.poll(copied).toBe(`${section.title}\n${section.content}`);
  }
  await page.getByRole("checkbox", { name: /С заголовками/ }).uncheck();
  await expect(preview.getByRole("heading")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Копировать раздел «Рекомендации»",
      exact: true,
    })
    .click();
  await expect.poll(copied).toBe("Не указано.");
  await page.getByRole("button", { name: "Копировать все секции" }).click();
  await expect
    .poll(copied)
    .toBe(
      legacySections.map((section) => section.content).join("\n\n") +
        `\n\n${legacyWarning}`,
    );
});

test("legacy parsing preserves multiline content, mixed heading styles and unknown prose", () => {
  expect(
    reportSections(
      "Жалобы: Слабость.\r\nВторая строка: текст.\r\n\r\nАнамнез\r\nНе указано.",
    ),
  ).toEqual([
    {
      id: "section-0",
      title: "Жалобы",
      text: "Слабость.\nВторая строка: текст.",
    },
    { id: "section-1", title: "Анамнез", text: "Не указано." },
  ]);
  expect(
    reportSections("Шағымдары: Әлсіздік.\nҚорытынды: Мәтін.").map(
      ({ title, text }) => ({ title, text }),
    ),
  ).toEqual([
    { title: "Шағымдары", text: "Әлсіздік." },
    { title: "Қорытынды", text: "Мәтін." },
  ]);
  for (const text of [
    "Врач записал: Жалобы: слабость.\nАнамнез: Не указано.",
    "Вступление\nЖалобы: Слабость.\nАнамнез: Не указано.",
    "Жалобы: Слабость.\nПроизвольный раздел: Текст.",
  ])
    expect(reportSections(text)).toEqual([{ id: "report", title: "", text }]);
});

for (const variant of ["json", "legacy-watermark", "fenced-json"]) {
  test(`structured report supports separate copy and hidden headings: ${variant}`, async ({
    page,
  }) => {
    const json = JSON.stringify({ sections: jsonSections });
    const result =
      variant === "legacy-watermark"
        ? `${json}\n\n---\n${warning}`
        : variant === "fenced-json"
          ? `\`\`\`json\n${json}\n\`\`\``
          : json;
    await page.route("**/api/status/structured", (route) =>
      route.fulfill({
        json: { status: "done", result_text: result },
      }),
    );
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as unknown as { copiedText: string }).copiedText = text;
          },
        },
      });
    });
    await page.goto("/history/structured");
    const preview = page.getByRole("region", {
      name: "Превью консультативного листа",
    });
    await expect(
      preview.getByRole("heading", { name: jsonSections[0].title }),
    ).toBeVisible();
    await expect(preview).not.toContainText('"sections"');
    if (variant === "legacy-watermark")
      await expect(preview).toContainText(warning);
    await page.getByRole("checkbox", { name: /По отдельности/ }).check();
    await page
      .getByRole("button", {
        name: `Копировать раздел «${jsonSections[0].title}»`,
      })
      .click();
    const copied = () =>
      page.evaluate(
        () => (window as unknown as { copiedText: string }).copiedText,
      );
    await expect
      .poll(copied)
      .toBe(`${jsonSections[0].title}\n${jsonSections[0].content}`);
    await page.getByRole("checkbox", { name: /С заголовками/ }).uncheck();
    await expect(preview.getByRole("heading")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: `Копировать раздел «${jsonSections[0].title}»`,
      })
      .click();
    await expect.poll(copied).toBe(jsonSections[0].content);
    await page.getByRole("button", { name: "Копировать все секции" }).click();
    await expect
      .poll(copied)
      .toBe(
        jsonSections.map((section) => section.content).join("\n\n") +
          (variant === "legacy-watermark" ? `\n\n${warning}` : ""),
      );
  });
}

test("invalid JSON sections preserve the entire original report", () => {
  for (const text of [
    '{"sections":',
    '{"sections": []}',
    '{"sections": [{"title": "План", "content": null}]}',
  ]) {
    expect(reportSections(text)).toEqual([{ id: "report", title: "", text }]);
  }
});

async function authenticate(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: "demo-doctor",
        is_temporary_password: false,
        email: "doctor@clinic.kz",
        subscription_expires_at: null,
      },
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await authenticate(page);
  await mockTemplates(page);
  const jobs = demoRecordings.map((recording) => ({
    job_id: recording.id,
    status:
      recording.status === "processing" ? "processing_llm" : recording.status,
    created_at: recording.createdAt,
    result_text:
      recording.status === "done"
        ? recording.sections
            .map((section) => `${section.title}\n${section.text}`)
            .join("\n\n")
        : null,
  }));
  await page.route("**/api/jobs/history", (route) =>
    route.fulfill({ json: jobs }),
  );
  await page.route("**/api/status/*", (route) => {
    const job = jobs.find((job) => route.request().url().endsWith(job.job_id));
    return job
      ? route.fulfill({ json: job })
      : route.fulfill({
          status: 404,
          json: { detail: "Запись не найдена или срок её хранения истёк." },
        });
  });
  await page.route("**/api/audit/event", (route) =>
    route.fulfill({ json: { status: "logged" } }),
  );
});

test("authenticated deep links survive reload and browser navigation", async ({
  page,
}) => {
  await page.goto("/history/consultation-1");
  await expect(
    page.getByRole("heading", { name: "Консультация", exact: true }),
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

test("the last output format follows the account across consultations and reloads", async ({
  page,
}) => {
  const headings = page.getByRole("checkbox", { name: /^С заголовками/ });
  const bold = page.getByRole("checkbox", { name: /Жирные заголовки/ });
  const separate = page.getByRole("checkbox", { name: /По отдельности/ });
  await page.goto("/history/consultation-1");
  await bold.uncheck();
  await headings.uncheck();
  await separate.check();

  await page.goto("/history/consultation-2");
  await expect(headings).not.toBeChecked();
  await expect(separate).toBeChecked();
  await headings.check();
  await expect(bold).not.toBeChecked();
  await page.reload();
  await expect(headings).toBeChecked();
  await expect(bold).not.toBeChecked();
  await expect(separate).toBeChecked();

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: "other-doctor",
        is_temporary_password: false,
        email: "other@clinic.kz",
        subscription_expires_at: null,
      },
    }),
  );
  await page.reload();
  await expect(bold).toBeChecked();
  await expect(separate).not.toBeChecked();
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

test("templates persist on the server across edits, reload and direct links", async ({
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
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: exampleTemplate.name, exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Изменённый шаблон", exact: true })
    .click();
  const url = page.url();
  await page.goto(url);
  await expect(
    page.getByLabel("Название шаблона", { exact: true }),
  ).toHaveValue("Изменённый шаблон");
  await expect(
    page.getByLabel("Инструкция для консультативного листа", { exact: true }),
  ).toHaveValue("Жалобы и рекомендации. Только факты из записи.");
});

test("settings show the signed-in email and the past expiration date in Almaty", async ({
  page,
}) => {
  const expiration = "2024-11-29T21:15:00+00:00";
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: "doctor-custom",
        is_temporary_password: false,
        email: "actual-login@clinic.kz",
        subscription_expires_at: expiration,
      },
    }),
  );
  await page.goto("/settings");
  await expect(
    page.getByText("actual-login@clinic.kz", { exact: true }),
  ).toBeVisible();
  const date = page.locator("time");
  await expect(date).toContainText("30 ноября 2024");
  await expect(date).toHaveAttribute("datetime", expiration);
  await expect(page.getByText("Пример", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button").last()).toHaveText(
    "Удалить аккаунт",
  );
});

test("account deletion can be cancelled, retried and confirmed", async ({
  page,
}) => {
  const expectedAccounts: (string | undefined)[] = [];
  let accountDeleted = false;
  let completeDelete!: () => void;
  const pendingDelete = new Promise<void>((resolve) => {
    completeDelete = resolve;
  });
  await page.route("**/api/auth/me", async (route) => {
    if (route.request().method() === "GET") {
      if (accountDeleted)
        return route.fulfill({ status: 401, json: { detail: "Unauthorized" } });
      return route.fallback();
    }
    expectedAccounts.push(route.request().headers()["x-expected-user-id"]);
    if (expectedAccounts.length === 1)
      return route.fulfill({
        status: 503,
        json: { detail: "Попробуйте позже" },
      });
    await pendingDelete;
    accountDeleted = true;
    return route.fulfill({ json: { status: "account_deleted" } });
  });
  await page.goto("/settings");
  await expect(
    page.getByText("Срок подписки не указан", { exact: true }),
  ).toBeVisible();
  const deleteButton = page.getByRole("button", {
    name: "Удалить аккаунт",
    exact: true,
  });
  const dialog = page.waitForEvent("dialog");
  const click = deleteButton.click();
  const confirmation = await dialog;
  expect(confirmation.message()).toContain("doctor@clinic.kz");
  await confirmation.dismiss();
  await click;
  expect(expectedAccounts).toEqual([]);
  await expect(deleteButton).toBeEnabled();

  await page.evaluate(() => {
    sessionStorage.setItem("dictum.job.demo-doctor", "job-1");
    sessionStorage.setItem("dictum.job.other-doctor", "job-2");
  });
  page.once("dialog", (value) => value.accept());
  await deleteButton.click();
  await expect(page.getByRole("alert")).toHaveText("Попробуйте позже");
  await expect(deleteButton).toBeEnabled();
  await expect(page).toHaveURL("/settings");

  page.once("dialog", (value) => value.accept());
  await deleteButton.click();
  try {
    await expect(
      page.getByRole("button", { name: "Удаляем аккаунт…" }),
    ).toBeDisabled();
    await expect
      .poll(() => expectedAccounts)
      .toEqual(["demo-doctor", "demo-doctor"]);
  } finally {
    completeDelete();
  }
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("status")).toHaveText("Аккаунт удалён");
  expect(
    await page.evaluate(() => sessionStorage.getItem("dictum.job.demo-doctor")),
  ).toBeNull();
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("dictum.job.other-doctor"),
    ),
  ).toBe("job-2");
  await page.goto("/settings");
  await expect(page).toHaveURL("/login");
});

test("a session that expires before account deletion returns to login", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 401, json: { detail: "Unauthorized" } })
      : route.fallback(),
  );
  await page.goto("/settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Удалить аккаунт", exact: true })
    .click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("status")).toHaveText(
    "Сессия истекла. Войдите заново.",
  );
});

test("missing, processing and error screens provide a way back", async ({
  page,
}) => {
  const cases = [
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
    ["/history/consultation-1", "Консультация", "report"],
    ["/settings", "Настройки", "settings"],
    ["/settings/templates", "Мои шаблоны", "templates"],
    ["/settings/templates/new", "Без названия", "template-new"],
    [
      `/settings/templates/${exampleTemplate.id}`,
      exampleTemplate.name,
      "template-edit",
    ],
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
      json: {
        user_id: "demo-doctor",
        is_temporary_password: true,
        email: "doctor@clinic.kz",
        subscription_expires_at: null,
      },
    }),
  );
  await page.goto("/settings/templates/new");
  await expect(page).toHaveURL("/change-password");
  await expect(
    page.getByRole("heading", { name: "Задайте новый пароль" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});
