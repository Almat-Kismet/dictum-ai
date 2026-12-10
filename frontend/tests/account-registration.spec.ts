import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mockTemplates } from "./templates-api";

const registrationPath = "/settings/accounts/new";
const registrationTitle = "Регистрация аккаунтов";
const account = {
  email: "new@clinic.kz",
  temporary_password: "Temporary1!",
  first_name: "Айдана",
  last_name: "Сәрсенова",
};

async function mockProfile(page: Page, canRegisterAccounts: boolean) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user_id: canRegisterAccounts ? "registrar" : "doctor",
        email: canRegisterAccounts
          ? "almat.kismet@dictum.kz"
          : "doctor@clinic.kz",
        is_temporary_password: false,
        subscription_expires_at: null,
        can_register_accounts: canRegisterAccounts,
      },
    }),
  );
  await mockTemplates(page);
}

test("administrator can register a doctor from settings and retry a duplicate email", async ({
  page,
}) => {
  await mockProfile(page, true);
  const submissions: unknown[] = [];
  await page.route("**/api/auth/admin/accounts", (route) => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    submissions.push(request.postDataJSON());
    return submissions.length === 1
      ? route.fulfill({
          status: 409,
          json: { detail: "Аккаунт с таким Email уже существует." },
        })
      : route.fulfill({ status: 201, json: { user_id: "new-doctor" } });
  });

  await page.goto("/settings");
  await page.getByRole("link", { name: registrationTitle }).click();
  await expect(page).toHaveURL(registrationPath);
  await expect(
    page.getByRole("heading", { name: registrationTitle }),
  ).toBeVisible();
  const form = page.getByRole("form", { name: registrationTitle });
  const email = form.getByLabel("Email", { exact: true });
  const password = form.getByLabel("Временный пароль", { exact: true });
  const firstName = form.getByLabel("Имя", { exact: true });
  const lastName = form.getByLabel("Фамилия", { exact: true });
  const submit = form.getByRole("button", { name: "Создать аккаунт" });
  await expect(form.locator("input[required]")).toHaveCount(4);
  await expect(password).toHaveAttribute("type", "password");
  await email.fill(account.email);
  await password.fill(account.temporary_password);
  await firstName.fill(` ${account.first_name} `);
  await lastName.fill(account.last_name);

  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Аккаунт с таким Email уже существует.",
  );
  expect(submissions).toEqual([account]);
  await expect(email).toHaveValue(account.email);

  const availableEmail = "available@clinic.kz";
  await email.fill(availableEmail);
  await submit.click();
  await expect(form.getByRole("status")).toContainText("Аккаунт создан");
  expect(submissions).toEqual([account, { ...account, email: availableEmail }]);
  for (const field of [email, password, firstName, lastName]) {
    await expect(field).toHaveValue("");
  }
  expect(
    await form.evaluate((element) =>
      (element as HTMLFormElement).checkValidity(),
    ),
  ).toBe(false);
  await page
    .getByRole("link", { name: "Настройки", exact: true })
    .last()
    .click();
  await expect(page).toHaveURL("/settings");
});

test("regular users cannot open account registration through settings or by URL", async ({
  page,
}) => {
  await mockProfile(page, false);
  await page.goto(registrationPath);
  await expect(page).toHaveURL("/settings");
  await expect(
    page.getByRole("heading", { name: "Настройки", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: registrationTitle })).toHaveCount(
    0,
  );
  await expect(page.getByRole("form", { name: registrationTitle })).toHaveCount(
    0,
  );
});
