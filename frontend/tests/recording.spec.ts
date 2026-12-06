import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { exampleTemplate, mockTemplates } from "./templates-api";

const result =
  "Жалобы\nТестовая консультация.\n\nРекомендации\nТребуется проверка врачом.";
const pauseButton = (page: Page) =>
  page.getByRole("button", { name: "Пауза", exact: true });
const reportLink = (page: Page) =>
  page.getByRole("link", { name: "Открыть протокол приёма" });

async function start(page: Page, waitForAudio = false) {
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await expect(pauseButton(page)).toBeEnabled();
  if (waitForAudio)
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { audioBytes: number }).audioBytes,
        ),
      )
      .toBeGreaterThan(0);
}
test.beforeEach(async ({ page }) => {
  await mockTemplates(page);
  await page.addInitScript(() => {
    const browserRecorder = window.MediaRecorder;
    const state = window as unknown as { audioBytes: number };
    state.audioBytes = 0;
    window.MediaRecorder = class extends browserRecorder {
      constructor(stream: MediaStream, options?: MediaRecorderOptions) {
        super(stream, options);
        this.addEventListener("dataavailable", (event) => {
          state.audioBytes += event.data.size;
        });
      }
    };
  });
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
  await page.route("**/api/auth/token", (route) =>
    route.fulfill({ json: { token: "upload-token" } }),
  );
  await page.route("**/api/audit/event", (route) =>
    route.fulfill({ json: { status: "logged" } }),
  );
  await page.route("**/api/jobs/history", (route) =>
    route.fulfill({ json: [] }),
  );
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 1000 },
]) {
  test(`all recording states fit at ${viewport.width}×${viewport.height}`, async ({
    page,
    isMobile,
  }) => {
    const mobileLayout = viewport.width < 760;
    test.skip(isMobile !== mobileLayout, "Run on the matching browser profile");
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    let finished = false;
    await page.route("**/api/upload", (route) =>
      route.fulfill({ json: { status: "queued", job_id: "layout-job" } }),
    );
    await page.route("**/api/status/layout-job", (route) =>
      route.fulfill({
        json: finished
          ? { status: "done", result_text: result }
          : { status: "processing_llm", result_text: null },
      }),
    );
    await page.goto("/");
    const header = (await page.locator(".workspace-header").boundingBox())!;
    const top = header.y + header.height;
    const bottom = mobileLayout
      ? (await page.locator(".workspace-sidebar").boundingBox())!.y
      : viewport.height;
    const middle = (top + bottom) / 2;
    const orbit = (await page.locator(".mic-orbit").boundingBox())!;
    const consent = (await page.locator(".consent-card").boundingBox())!;
    const template = (await page.getByLabel("Шаблон протокола").boundingBox())!;
    expect(consent.y - (orbit.y + orbit.height)).toBeGreaterThanOrEqual(32);
    expect(orbit.y).toBeGreaterThan(top);
    expect(template.y + template.height).toBeLessThan(bottom);

    await start(page, true);
    await expect(page.getByRole("heading", { name: "Приём идёт" })).toHaveCount(
      0,
    );
    const timer = page.getByRole("timer");
    await expect(timer).toHaveCSS("font-size", mobileLayout ? "18px" : "22px");
    const timerBox = (await timer.boundingBox())!;
    expect(timerBox.y - top).toBeGreaterThanOrEqual(0);
    expect(timerBox.y - top).toBeLessThanOrEqual(32);
    const wave = (await page.locator(".audio-waveform").boundingBox())!;
    const timerBottom = timerBox.y + timerBox.height;
    const actionsTop = (await page.locator(".recorder-controls").boundingBox())!
      .y;
    expect(wave.y).toBeGreaterThan(timerBottom);
    expect(wave.y + wave.height).toBeLessThan(actionsTop);
    expect(
      Math.abs(wave.y + wave.height / 2 - (timerBottom + actionsTop) / 2),
    ).toBeLessThanOrEqual(2);

    const send = page.getByRole("button", { name: "Отправить", exact: true });
    const discard = page.getByRole("button", { name: "Удалить", exact: true });
    const recordingDiscard = (await discard.boundingBox())!;
    await pauseButton(page).click();
    const resume = page.getByRole("button", {
      name: "Продолжить",
      exact: true,
    });
    await expect(resume).toBeEnabled();
    await expect(
      page.getByRole("heading", { name: "Запись на паузе" }),
    ).toHaveCount(0);
    const pausedDiscard = (await discard.boundingBox())!;
    expect(pausedDiscard.height).toBeGreaterThanOrEqual(44);
    expect(pausedDiscard.y + pausedDiscard.height).toBeLessThan(bottom);
    if (mobileLayout) {
      expect(pausedDiscard).toEqual(recordingDiscard);
      expect((await resume.boundingBox())!.y).toBe(pausedDiscard.y);
      expect((await send.boundingBox())!.y).toBe(pausedDiscard.y);
      if (viewport.width <= 374)
        await expect(resume).toHaveCSS("flex-direction", "column");
    }

    await send.click();
    const progress = page.getByRole("progressbar");
    await expect(progress).toHaveAttribute("aria-valuenow", "85");
    await expect(
      page.getByRole("heading", { name: "Готовим протокол" }),
    ).toHaveCount(0);
    const thinking = (await page.locator(".thinking-animation").boundingBox())!;
    const progressBox = (await progress.boundingBox())!;
    expect(thinking.y).toBeGreaterThan(top);
    expect(thinking.y + thinking.height / 2).toBeLessThan(middle);
    expect(progressBox.y + progressBox.height).toBeLessThan(bottom);

    finished = true;
    await expect(reportLink(page)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Протокол готов" }),
    ).toHaveCount(0);
    const success = (await page.locator(".success-animation").boundingBox())!;
    const actions = (await page
      .locator(".recorder-finish-actions")
      .boundingBox())!;
    expect(success.y).toBeGreaterThan(top);
    expect(success.y + success.height / 2).toBeLessThan(middle);
    expect(actions.y + actions.height).toBeLessThan(bottom);
  });
}

test("the waveform shows quiet pulses and tall peaks, and rests when motion stops", async ({
  isMobile,
  page,
}) => {
  await page.addInitScript(() => {
    AnalyserNode.prototype.getFloatTimeDomainData = (data) => {
      const amplitude = Number(
        document.documentElement.dataset.testAmplitude ?? "0",
      );
      for (let index = 0; index < data.length; index += 2) {
        data[index] = amplitude;
        data[index + 1] = -amplitude;
      }
    };
  });
  await page.clock.install();
  await start(page);
  const waveform = page.locator(".audio-waveform");
  const paintedColumns = (row: number) =>
    waveform.evaluate((element, rowFraction) => {
      const canvas = element as HTMLCanvasElement;
      const { width, height } = canvas;
      const pixels = canvas
        .getContext("2d")!
        .getImageData(0, Math.floor(height * rowFraction), width, 1).data;
      return Array.from({ length: width }, (_, column) => column).filter(
        (column) => pixels[column * 4 + 3] > 128,
      );
    }, row);
  const setAmplitude = (value: number) =>
    page.evaluate((amplitude) => {
      document.documentElement.dataset.testAmplitude = String(amplitude);
    }, value);

  await page.clock.runFor(160);
  expect(await paintedColumns(0.47)).toHaveLength(0);
  await setAmplitude(0.004);
  await page.clock.runFor(68);
  const initial = await paintedColumns(0.47);
  expect(initial.length).toBeGreaterThan(0);
  expect(initial[0]).toBeLessThan(20);
  await setAmplitude(0);
  await page.clock.runFor(320);
  const shifted = await paintedColumns(0.47);
  expect(shifted.length).toBeGreaterThan(0);
  expect(shifted[0]).toBeGreaterThan(initial[0] + 20);
  await setAmplitude(0.6);
  await page.clock.runFor(160);
  expect((await waveform.boundingBox())!.height).toBeGreaterThanOrEqual(
    isMobile ? 180 : 230,
  );
  expect((await paintedColumns(0.03)).length).toBeGreaterThan(0);
  await pauseButton(page).click();
  expect(await paintedColumns(0.47)).toHaveLength(0);
  expect((await paintedColumns(0.5)).length).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.clock.runFor(320);
  expect(await paintedColumns(0.47)).toHaveLength(0);
  expect((await paintedColumns(0.5)).length).toBeGreaterThan(0);
});

test("consent gates real capture; pause stops time; navigation preserves recording; delete resets consent", async ({
  page,
}) => {
  const audits: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/audit/event"))
      audits.push(request.postDataJSON().action);
  });
  await page.clock.install();
  await page.goto("/");
  const button = page.getByRole("button", {
    name: "Начать запись",
    exact: true,
  });
  await expect(button).toBeDisabled();
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await button.click();
  await expect(
    page.getByRole("button", { name: "Пауза", exact: true }),
  ).toBeVisible();
  await page.clock.fastForward(5000);
  await expect(page.getByRole("timer")).toContainText("00:05");
  await page.getByRole("button", { name: "Пауза", exact: true }).click();
  await page.clock.fastForward(60000);
  await expect(page.getByRole("timer")).toContainText("00:05");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "История", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: /Консультация продолжается/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Консультация продолжается/ }).click();
  await expect(page.getByRole("timer")).toContainText("00:05");
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.clock.fastForward(3000);
  await expect(page.getByRole("timer")).toContainText("00:08");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(button).toBeDisabled();
  await expect(
    page.getByRole("checkbox", { name: /Я получил/ }),
  ).not.toBeChecked();
  await expect
    .poll(() => audits)
    .toEqual(["audio_paused", "audio_deleted_before_upload"]);
});

test("timer changes at 50 and 55 minutes and pauses automatically at one hour", async ({
  page,
}) => {
  await page.clock.install();
  await start(page);
  await page.clock.fastForward(3_000_000);
  await expect(page.getByRole("timer")).toHaveClass(/timer-warning/);
  await page.clock.fastForward(300_000);
  await expect(page.getByRole("timer")).toHaveClass(/timer-danger/);
  await page.clock.fastForward(300_000);
  await expect(page.getByRole("timer")).toContainText("60:00");
  await expect(
    page.getByRole("button", { name: "Продолжить", exact: true }),
  ).toBeDisabled();
});

test("records real browser audio, uploads correct MIME and consent, processes, opens own report", async ({
  page,
}, testInfo) => {
  let requestId = "";
  await page.route("**/api/upload", async (route) => {
    const request = route.request();
    requestId = request.headers()["x-request-id"];
    expect(requestId).toBeTruthy();
    const body = request.postDataBuffer()!.toString();
    expect(body).toContain('filename="consultation.webm"');
    expect(body).toContain("Content-Type: audio/webm");
    expect(body).toContain('name="patient_consent"\r\n\r\ntrue');
    expect(body.replace(/\r\n/g, "\n")).toContain(exampleTemplate.prompt);
    await route.fulfill({ json: { status: "queued", job_id: "own-job" } });
  });
  let calls = 0;
  await page.route("**/api/status/own-job", (route) =>
    route.fulfill({
      json:
        ++calls <= 2
          ? { status: "processing_transcription", result_text: null }
          : { status: "done", result_text: result },
    }),
  );
  await start(page, true);
  await page.screenshot({
    path: testInfo.outputPath("recording.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "65",
  );
  await page.screenshot({
    path: testInfo.outputPath("processing.png"),
    fullPage: true,
  });
  await expect(reportLink(page)).toBeVisible({ timeout: 15_000 });
  await page.screenshot({
    path: testInfo.outputPath("done.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "Открыть протокол приёма" }).click();
  await expect(page).toHaveURL("/history/own-job");
  await expect(page.locator(".consultation-banner")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Превью консультативного листа" }),
  ).toContainText("Тестовая консультация.");
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Превью консультативного листа" }),
  ).toContainText("Требуется проверка врачом.");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Запись", exact: true })
    .click();
  await expect(reportLink(page)).toBeVisible();
  await page.getByRole("button", { name: "Начать новую консультацию" }).click();
  await expect(
    page.getByRole("checkbox", { name: /Я получил/ }),
  ).not.toBeChecked();
});

test("the selected saved instruction is fixed at capture start even if its template is edited", async ({
  page,
}) => {
  const custom = {
    ...exampleTemplate,
    id: "custom",
    name: "Мой шаблон",
    prompt: "Исходная инструкция выбранного шаблона.",
  };
  await mockTemplates(page, [exampleTemplate, custom]);
  let uploaded = "";
  await page.route("**/api/upload", async (route) => {
    uploaded = route.request().postDataBuffer()!.toString();
    await route.fulfill({ json: { status: "queued", job_id: "selected-job" } });
  });
  await page.route("**/api/status/selected-job", (route) =>
    route.fulfill({
      json: { status: "done", result_text: result },
    }),
  );
  await page.goto("/");
  await page.getByLabel("Шаблон протокола").selectOption(custom.id);
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await expect(pauseButton(page)).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { audioBytes: number }).audioBytes,
      ),
    )
    .toBeGreaterThan(0);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Настройки", exact: true })
    .click();
  await page.getByRole("link", { name: /Мои шаблоны/ }).click();
  await page.getByRole("link", { name: custom.name, exact: true }).click();
  await page
    .getByLabel("Инструкция для консультативного листа", { exact: true })
    .fill("Изменённая инструкция для следующей записи.");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page).toHaveURL("/settings/templates");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Запись", exact: true })
    .click();
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Открыть протокол приёма" }),
  ).toBeVisible();
  expect(uploaded).toContain(custom.prompt);
  expect(uploaded).not.toContain("Изменённая инструкция");
  expect(uploaded).not.toContain(exampleTemplate.prompt);
});

test("denied microphone access stays retryable without upload", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("Denied", "NotAllowedError"));
  });
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Я получил/ }).check();
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Разрешите доступ к микрофону",
  );
  await expect(
    page.getByRole("button", { name: "Начать запись", exact: true }),
  ).toBeEnabled();
});

test("network failure preserves audio across reload and retries with the same id", async ({
  page,
}) => {
  let attempts = 0;
  const ids: string[] = [];
  await page.route("**/api/upload", (route) => {
    ids.push(route.request().headers()["x-request-id"]);
    if (++attempts === 1) return route.abort("internetdisconnected");
    return route.fulfill({
      json: { status: "queued", job_id: "restored-job" },
    });
  });
  await page.route("**/api/status/restored-job", (route) =>
    route.fulfill({ json: { status: "done", result_text: result } }),
  );
  await start(page, true);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(
    page.getByText("Ожидаем соединения", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(reportLink(page)).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
});

test("expired subscription preserves the recording for a manual retry", async ({
  page,
}) => {
  let blocked = true;
  await page.route("**/api/auth/token", (route) =>
    blocked
      ? route.fulfill({ status: 402, json: { detail: "Expired" } })
      : route.fulfill({ json: { token: "valid" } }),
  );
  await page.route("**/api/upload", (route) =>
    route.fulfill({ json: { status: "queued", job_id: "retry-job" } }),
  );
  await page.route("**/api/status/retry-job", (route) =>
    route.fulfill({ json: { status: "error", result_text: null } }),
  );
  await start(page, true);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Подписка неактивна");
  blocked = false;
  await page
    .getByRole("button", { name: "Попробовать ещё раз", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось обработать аудиозапись",
  );
  await expect(
    page.getByRole("link", { name: "Открыть протокол приёма" }),
  ).toHaveCount(0);
});

test("account deletion clears the local backup of an unsent recording", async ({
  page,
}) => {
  await page.route("**/api/auth/token", (route) =>
    route.fulfill({ status: 402, json: { detail: "Expired" } }),
  );
  await page.route("**/api/auth/me", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ json: { status: "account_deleted" } })
      : route.fallback(),
  );
  const backupExists = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve, reject) => {
          const open = indexedDB.open("DictumRecordings", 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("pending", "readonly");
            const count = tx.objectStore("pending").count("doctor");
            tx.oncomplete = () => {
              db.close();
              resolve(count.result > 0);
            };
            tx.onerror = () => {
              db.close();
              reject(tx.error);
            };
          };
        }),
    );

  await start(page, true);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Подписка неактивна");
  expect(await backupExists()).toBe(true);
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Удалить аккаунт", exact: true })
    .click();
  await expect(page).toHaveURL("/login");
  await expect.poll(backupExists).toBe(false);
});

test("unstructured report stays intact even when headings are hidden", async ({
  page,
}) => {
  const text =
    "Произвольный формат\nСтрока 2\n\n* Сгенерировано ИИ. Требуется проверка врачом.";
  await page.route("**/api/status/plain", (route) =>
    route.fulfill({ json: { status: "done", result_text: text } }),
  );
  await page.goto("/history/plain");
  const preview = page.getByRole("region", {
    name: "Превью консультативного листа",
  });
  await expect(preview).toContainText(text);
  await page.getByRole("checkbox", { name: /С заголовками/ }).uncheck();
  await expect(preview).toContainText(text);
});

test("reload resumes an accepted job without another upload; expired job allows a clean start", async ({
  page,
}) => {
  let uploads = 0;
  let expired = false;
  await page.addInitScript(() =>
    sessionStorage.setItem("dictum.job.doctor", "accepted-job"),
  );
  await page.route("**/api/upload", (route) => {
    uploads++;
    return route.abort();
  });
  await page.route("**/api/status/accepted-job", (route) =>
    expired
      ? route.fulfill({ status: 410, json: { detail: "Job expired" } })
      : route.fulfill({
          json: { status: "processing_llm", result_text: null },
        }),
  );
  await page.goto("/");
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "85",
  );
  expired = true;
  await expect(page.getByRole("alert")).toContainText("срок её хранения истёк");
  await expect(
    page.getByRole("button", { name: "Попробовать ещё раз", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Начать новую консультацию" }).click();
  await expect(
    page.getByRole("button", { name: "Начать запись", exact: true }),
  ).toBeDisabled();
  expect(uploads).toBe(0);
});

test("expired and other-account backups are never uploaded", async ({
  page,
}) => {
  let uploads = 0;
  await page.route("**/api/upload", (route) => {
    uploads++;
    return route.abort();
  });
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: /Я получил/ })).toBeEnabled();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("DictumRecordings", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("pending", "readwrite");
      const store = tx.objectStore("pending");
      store.put({
        userId: "doctor",
        id: "expired",
        blob: new Blob(["old"], { type: "audio/webm" }),
        instruction: "",
        timestamp: Date.now() - 660_000,
      });
      store.put({
        userId: "another-doctor",
        id: "other",
        blob: new Blob(["other"], { type: "audio/webm" }),
        instruction: "",
        timestamp: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.goto("/");
  const consent = page.getByRole("checkbox", { name: /Я получил/ });
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  expect(uploads).toBe(0);
});
