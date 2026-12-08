import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mockTemplates } from "./templates-api";

const activeSessions = [
  {
    id: "one",
    ip_address: "10.20.30.40",
    user_agent: "Chrome/120 Windows",
    created_at: "2026-11-28T06:00:00Z",
  },
  {
    id: "two",
    ip_address: "10.21.31.41",
    user_agent: "Safari/17 Macintosh",
    created_at: "2026-11-28T07:00:00Z",
  },
];

async function mockApi(
  page: Page,
  options: {
    temporary?: boolean;
    authenticated?: boolean;
    sessions?: boolean;
    trusted?: boolean;
  } = {},
) {
  await mockTemplates(page);
  let authenticated = options.authenticated || false;
  let temporary = options.temporary || false;
  let verificationCount = 0;
  const loginForms: URLSearchParams[] = [];
  await page.route("**/api/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me"))
      return route.fulfill({
        status: authenticated ? 200 : 401,
        json: authenticated
          ? {
              user_id: "doctor",
              is_temporary_password: temporary,
              email: "doctor@clinic.kz",
              subscription_expires_at: null,
            }
          : { detail: "Not authenticated" },
      });
    if (path.endsWith("/login")) {
      const form = new URLSearchParams(route.request().postData() || "");
      loginForms.push(form);
      if (options.trusted) {
        if (options.sessions && !form.has("kick_session_id"))
          return route.fulfill({
            json: {
              status: "session_limit_exceeded",
              active_sessions: activeSessions,
            },
          });
        authenticated = true;
        return route.fulfill({
          json: {
            access_token: "never-store-this",
            is_temporary_password: temporary,
          },
        });
      }
    }
    if (path.endsWith("/login") || path.endsWith("/resend-2fa"))
      return route.fulfill({
        json: {
          status: "2fa_required",
          pre_auth_token: "test-preauth",
          expires_in: 300,
          resend_after: 60,
        },
      });
    if (path.endsWith("/verify-2fa")) {
      const body = route.request().postDataJSON() as {
        code: string;
        kick_session_id?: string;
      };
      verificationCount++;
      if (body.code !== "001234")
        return route.fulfill({
          status: 400,
          json: { detail: "Неверный код подтверждения" },
        });
      if (options.sessions && !body.kick_session_id)
        return route.fulfill({
          json: {
            status: "session_limit_exceeded",
            active_sessions: activeSessions,
          },
        });
      authenticated = true;
      return route.fulfill({
        json: {
          access_token: "never-store-this",
          is_temporary_password: temporary,
        },
      });
    }
    if (path.endsWith("/change-password")) {
      temporary = false;
      return route.fulfill({ json: { status: "success" } });
    }
    if (path.endsWith("/logout")) {
      authenticated = false;
      return route.fulfill({ json: { status: "logged_out" } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return { verificationCount: () => verificationCount, loginForms };
}
async function submitCredentials(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
  await page.getByLabel("Пароль", { exact: true }).fill("Temporary1!");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
}
async function login(page: Page) {
  await submitCredentials(page);
  await expect(
    page.getByRole("heading", { name: "Проверьте почту" }),
  ).toBeVisible();
}
async function verify(page: Page) {
  await page.getByLabel("Код подтверждения", { exact: true }).fill("001234");
  await page.getByRole("button", { name: "Подтвердить вход" }).click();
}

const desktopPort = 49152;
const desktopState = "s".repeat(43);
const desktopChallenge = "p".repeat(43);
const desktopCode = "c".repeat(43);
const desktopPath = `/desktop-login?port=${desktopPort}&state=${desktopState}&code_challenge=${desktopChallenge}`;
const desktopCallback = `http://127.0.0.1:${desktopPort}/callback?code=${desktopCode}&state=${desktopState}`;

async function mockDesktopApproval(page: Page, atLimit = false) {
  const requests: unknown[] = [];
  await page.route(`http://127.0.0.1:${desktopPort}/callback?**`, (route) =>
    route.fulfill({ body: "Вернитесь в Dictum AI Agent." }),
  );
  await page.route("**/api/auth/desktop/authorize", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (atLimit && !body.kick_session_id) {
      return route.fulfill({
        json: {
          status: "session_limit_exceeded",
          active_sessions: [
            { ...activeSessions[0], client_type: "web", is_current: true },
            { ...activeSessions[1], client_type: "desktop" },
          ],
        },
      });
    }
    return route.fulfill({ json: { status: "authorized", code: desktopCode } });
  });
  return requests;
}

test("desktop handoff confirms a signed-in account and asks which session to end", async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  const requests = await mockDesktopApproval(page, true);
  await page.goto(desktopPath);
  await expect(
    page.getByRole("button", { name: "Продолжить как doctor@clinic.kz" }),
  ).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole("button", { name: "Продолжить как doctor@clinic.kz" }).click();
  await expect(page.getByText("Текущий браузер", { exact: true })).toBeVisible();
  const agent = page.locator("article", { hasText: "Dictum AI Agent" });
  await agent.getByRole("button", { name: "Завершить сессию и войти" }).click();
  await expect(page).toHaveURL(desktopCallback);
  expect(requests).toEqual([
    { port: desktopPort, code_challenge: desktopChallenge, expected_user_id: "doctor" },
    {
      port: desktopPort,
      code_challenge: desktopChallenge,
      expected_user_id: "doctor",
      kick_session_id: "two",
    },
  ]);
});

test("desktop handoff resumes automatically after 2FA and required password change", async ({
  page,
}) => {
  await mockApi(page, { authenticated: true, temporary: true });
  const requests = await mockDesktopApproval(page);
  await page.goto(desktopPath);
  await page.getByRole("button", { name: "Выйти" }).click();
  await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
  await page.getByLabel("Пароль", { exact: true }).fill("Temporary1!");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await verify(page);
  await expect(page).toHaveURL(desktopPath);
  expect(requests).toHaveLength(0);
  await page.getByLabel("Текущий пароль", { exact: true }).fill("Temporary1!");
  await page.getByLabel("Новый пароль", { exact: true }).fill("Permanent2&");
  await page.getByLabel("Повторите новый пароль", { exact: true }).fill("Permanent2&");
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
  await expect(page).toHaveURL(desktopCallback);
  expect(requests).toHaveLength(1);
});

test("desktop handoff can switch accounts and rejects a malformed link", async ({ page }) => {
  await mockApi(page, { authenticated: true, trusted: true });
  const requests = await mockDesktopApproval(page);
  await page.goto(`${desktopPath}&port=65536`);
  await expect(page.getByRole("heading", { name: "Ссылка для входа недействительна" })).toBeVisible();
  await page.goto(desktopPath);
  await page.getByRole("button", { name: "Войти под другим аккаунтом" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(desktopPath);
  expect(requests).toHaveLength(0);
});

test("trusted browser completes login without requesting a code", async ({
  page,
}) => {
  const backend = await mockApi(page, { trusted: true });
  await submitCredentials(page);
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
  expect(backend.loginForms[0].get("remember_browser")).toBe("true");
  expect(backend.verificationCount()).toBe(0);
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
  ).toBe(0);
});

test("trusted browser selects a session and resubmits credentials", async ({
  page,
}) => {
  const backend = await mockApi(page, { trusted: true, sessions: true });
  await submitCredentials(page);
  await expect(
    page.getByRole("heading", { name: "Выберите сессию" }),
  ).toBeFocused();
  const replace = page.getByRole("button", {
    name: "Завершить сессию и войти",
  });
  await replace.nth(1).click();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
  expect(backend.loginForms).toHaveLength(2);
  expect(backend.loginForms[1].get("kick_session_id")).toBe("two");
  expect(backend.loginForms[1].get("password")).toBe("Temporary1!");
  expect(backend.verificationCount()).toBe(0);
});

test("trusted browser still requires changing a temporary password", async ({
  page,
}) => {
  const backend = await mockApi(page, { trusted: true, temporary: true });
  await submitCredentials(page);
  await expect(
    page.getByRole("heading", { name: "Задайте новый пароль" }),
  ).toBeVisible();
  await expect(page).toHaveURL("/change-password");
  expect(backend.verificationCount()).toBe(0);
});

test("login, 2FA with leading zeros, home, refresh and logout", async ({
  page,
}) => {
  await mockApi(page);
  await login(page);
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
  await expect(page).toHaveURL("/");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("dictum.auth.challenge.v1"),
    ),
  ).toBeNull();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Войдите в Dictum AI" }),
  ).toBeVisible();
});

test("required password change survives refresh and cannot be bypassed with URL", async ({
  page,
}) => {
  await mockApi(page, { temporary: true });
  await login(page);
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Задайте новый пароль" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Задайте новый пароль" }),
  ).toBeVisible();
  await expect(page).toHaveURL("/change-password");
  await page.getByLabel("Текущий пароль", { exact: true }).fill("Temporary1!");
  await page.getByLabel("Новый пароль", { exact: true }).fill("Permanent2&");
  await page
    .getByLabel("Повторите новый пароль", { exact: true })
    .fill("Different3!");
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
  await expect(page.getByRole("alert")).toHaveText("Пароли не совпадают");
  await page
    .getByLabel("Повторите новый пароль", { exact: true })
    .fill("Permanent2&");
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("selects a session to terminate after validating code", async ({
  page,
}) => {
  await mockApi(page, { sessions: true });
  await login(page);
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Выберите сессию" }),
  ).toBeVisible();
  await expect(page.getByText("IP: 10.20.*.*")).toBeVisible();
  await expect(page.getByText("10.20.30.40")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Завершить сессию и войти" })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("wrong code stays on verification; challenge survives refresh", async ({
  page,
}) => {
  await mockApi(page);
  await login(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Проверьте почту" }),
  ).toBeVisible();
  await page.getByLabel("Код подтверждения", { exact: true }).fill("999999");
  await page.getByRole("button", { name: "Подтвердить вход" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Неверный код подтверждения",
  );
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("expired verification offers login and resend observes cooldown", async ({
  page,
}) => {
  await mockApi(page);
  await page.clock.install();
  await login(page);
  await expect(
    page.getByRole("button", { name: /Отправить повторно через/ }),
  ).toBeDisabled();
  await page.clock.fastForward(61_000);
  await page.getByRole("button", { name: "Отправить код повторно" }).click();
  await expect(page.getByRole("status")).toContainText("Новый код отправлен");
  await page.clock.fastForward(301_000);
  await expect(page.getByRole("alert")).toContainText(
    "Время подтверждения истекло",
  );
  await page.getByRole("button", { name: "Вернуться ко входу" }).click();
  await expect(
    page.getByRole("heading", { name: "Войдите в Dictum AI" }),
  ).toBeVisible();
});

test("network and non-JSON failures are visible and retryable", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      status: 502,
      contentType: "text/html",
      body: "<h1>Bad gateway</h1>",
    }),
  );
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
  await page.getByLabel("Пароль", { exact: true }).fill("Temporary1!");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Сервис временно недоступен",
  );
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeEnabled();
});

test("login layout, exact consent text, password visibility and keyboard", async ({
  page,
}, testInfo) => {
  await mockApi(page);
  await page.goto("/login");
  await expect(page.locator(".legal")).toHaveText(
    "Нажимая кнопку «Войти», вы принимаете условия Пользовательского соглашения (v1.0 от 25.07.2026) и даете согласие на обработку данных в соответствии с Политикой конфиденциальности (v1.0 от 25.07.2026)",
  );
  const password = page.getByLabel("Пароль", { exact: true });
  await password.fill("Temporary1!");
  await page.getByRole("button", { name: "Показать: пароль" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Скрыть: пароль" }).click();
  await expect(password).toHaveAttribute("type", "password");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("login.png"),
    fullPage: true,
  });
  await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
  await password.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Проверьте почту" }),
  ).toBeVisible();
});

test("login links open both public documents and preserve the form", async ({
  page,
  context,
}) => {
  await mockApi(page);
  await context.route("**/api/**", (route) => route.abort());
  await page.goto("/login");
  const email = page.getByLabel("Email", { exact: true });
  await email.fill("doctor@clinic.kz");

  for (const { name, path, heading } of [
    {
      name: "Пользовательского соглашения",
      path: "/user-agreement",
      heading: /^ПОЛЬЗОВАТЕЛЬСКОЕ СОГЛАШЕНИЕ/,
    },
    {
      name: "Политикой конфиденциальности",
      path: "/privacy-policy",
      heading: /^ПОЛИТИКА КОНФИДЕНЦИАЛЬНОСТИ/,
    },
  ]) {
    const [documentPage] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("link", { name }).click(),
    ]);
    await expect(documentPage).toHaveURL(path);
    await documentPage.reload();
    await expect(
      documentPage.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
    await expect(
      documentPage.getByText("ДАТА ВСТУПЛЕНИЯ В СИЛУ: 28.07.2026"),
    ).toHaveCount(1);
    await expect
      .poll(() =>
        documentPage.evaluate(() => document.documentElement.scrollWidth),
      )
      .toBeLessThanOrEqual(documentPage.viewportSize()!.width);
    await documentPage.close();
  }

  await expect(page).toHaveURL("/login");
  await expect(email).toHaveValue("doctor@clinic.kz");
});

test("settings links open the public legal documents", async ({
  page,
  context,
}) => {
  await mockApi(page, { authenticated: true });
  await page.goto("/settings");

  for (const [title, path] of [
    ["Политика конфиденциальности", "/privacy-policy"],
    ["Пользовательское соглашение", "/user-agreement"],
  ]) {
    const [documentPage] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("link", { name: `Открыть: ${title}` }).click(),
    ]);
    await expect(documentPage).toHaveURL(path);
    await expect(documentPage).toHaveTitle(`${title} · Dictum AI`);
    await documentPage.close();
  }

  await expect(page).toHaveURL("/settings");
});

test("bootstrap network error does not pretend user logged out", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/me", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Не удалось подключиться" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Попробовать ещё раз" }),
  ).toBeVisible();
});

test("account lockout is shown without losing the login form", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      status: 423,
      json: {
        detail: "Слишком много неудачных попыток. Попробуйте через 15 минут",
      },
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
  await page.getByLabel("Пароль", { exact: true }).fill("Temporary1!");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("через 15 минут");
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
    "doctor@clinic.kz",
  );
});

test("expired pre-auth token returns to login with a message", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/verify-2fa", (route) =>
    route.fulfill({
      status: 401,
      json: { detail: "Сессия подтверждения истекла" },
    }),
  );
  await login(page);
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Войдите в Dictum AI" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Сессия подтверждения истекла",
  );
});

test("failed logout leaves a retryable error on the home page", async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  await page.route("**/api/auth/logout", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось связаться с сервером",
  );
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("unexpected successful response is rejected", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: {} }));
  await page.goto("/");
  await expect(
    page.getByText("Сервер вернул некорректный ответ. Попробуйте позже."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toHaveCount(0);
});

test("missing session cookie after verification gives a useful error", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, json: { detail: "No cookie" } }),
  );
  await login(page);
  await verify(page);
  await expect(
    page.getByText(
      "Не удалось сохранить сессию. Разрешите cookie для приложения и войдите заново.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Вернуться ко входу" }).click();
  await expect(
    page.getByRole("heading", { name: "Войдите в Dictum AI" }),
  ).toBeVisible();
});

test("legacy login response without timing metadata still requires 2FA and completes login", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      json: { status: "2fa_required", pre_auth_token: "legacy-preauth" },
    }),
  );
  await login(page);
  await expect(page).toHaveURL("/verify");
  await expect(
    page.getByLabel("Код подтверждения", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toHaveCount(0);
  await expect(page.getByText(/Код действует ещё/)).not.toContainText("NaN");
  await page.reload();
  await expect(
    page.getByLabel("Код подтверждения", { exact: true }),
  ).toBeVisible();
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("legacy server without resend keeps verification available and explains how to get another code", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      json: { status: "2fa_required", pre_auth_token: "legacy-preauth" },
    }),
  );
  await page.route("**/api/auth/resend-2fa", (route) =>
    route.fulfill({ status: 404, json: { detail: "Not Found" } }),
  );
  await page.clock.install();
  await login(page);
  await page.clock.fastForward(61_000);
  await page
    .getByRole("button", { name: "Отправить код повторно", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Повторная отправка пока недоступна на сервере",
  );
  await verify(page);
  await expect(
    page.getByRole("heading", { name: "Запись приёма" }),
  ).toBeVisible();
});

test("challenge compatibility rejects missing tokens and invalid timing metadata", async ({
  page,
}) => {
  await mockApi(page);
  for (const fields of [
    { pre_auth_token: "" },
    { expires_in: 0 },
    { expires_in: "300" },
    { resend_after: -1 },
    { expires_in: null },
  ]) {
    await page.route("**/api/auth/login", (route) =>
      route.fulfill({
        json: {
          status: "2fa_required",
          pre_auth_token: "test-preauth",
          ...fields,
        },
      }),
    );
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("doctor@clinic.kz");
    await page.getByLabel("Пароль", { exact: true }).fill("Temporary1!");
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Сервер вернул некорректный ответ",
    );
    await expect(
      page.getByLabel("Код подтверждения", { exact: true }),
    ).toHaveCount(0);
  }
});
