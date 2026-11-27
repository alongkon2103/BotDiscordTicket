// Authorized app QA. Reads temporary sessions from an ignored file, never logs them.
const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  path = require("node:path");
async function main() {
  const base = process.env.STUDIO_QA_URL || "https://aclassstore.com",
    origin = "https://aclassstore.com";
  const { cookies, expires } = JSON.parse(
    await fs.readFile(
      path.join(__dirname, "../data-local/admin-qa-session.json"),
      "utf8",
    ),
  );
  assert.ok(expires > Date.now(), "Regenerate expired QA sessions");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  let qaPage;
  try {
    const context = await browser.newContext({
        viewport: { width: 1600, height: 1100 },
      }),
      page = await context.newPage();
    qaPage = page;
    const prefix = base + "/api/admin/discord-studio",
      cookie = (role) =>
        (base.startsWith("https:") ? "__Secure-" : "") +
        "next-auth.session-token=" +
        cookies[role];
    assert.equal(
      (await context.request.get(prefix + "/api/state")).status(),
      401,
    );
    for (const role of ["user", "partnership"])
      assert.equal(
        (
          await context.request.get(prefix + "/api/state", {
            headers: { cookie: cookie(role) },
          })
        ).status(),
        403,
      );
    const stateResponse = await context.request.get(prefix + "/api/state", {
      headers: { cookie: cookie("admin") },
    });
    assert.equal(stateResponse.status(), 200);
    const state = await stateResponse.json();
    assert.equal(state.settings.production, false);
    assert.equal(
      (
        await context.request.post(prefix + "/api/preview", {
          headers: { cookie: cookie("admin"), origin: "https://evil.example" },
          data: {},
        })
      ).status(),
      403,
    );
    assert.equal(
      (
        await context.request.get(prefix + "/api/login", {
          headers: { cookie: cookie("admin") },
        })
      ).status(),
      404,
    );
    const sessionCookie = {
      name:
        (base.startsWith("https:") ? "__Secure-" : "") +
        "next-auth.session-token",
      value: cookies.admin,
      url: base,
      httpOnly: true,
      secure: base.startsWith("https:"),
      sameSite: "Lax",
    };
    await context.clearCookies();
    await context.addCookies([sessionCookie]);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    page.on("response", async (response) => {
      if (
        response.status() >= 400 &&
        response.url().includes("/discord-studio/") &&
        response.status() !== 401
      )
        console.log(
          "Studio response",
          new URL(response.url()).pathname,
          response.status(),
          (await response.text()).slice(0, 180),
        );
    });
    await page.goto(base + "/th/admin/discord-studio");
    const frame = page.frameLocator('iframe[title="Discord Message Studio"]');
    await frame.locator("#new-document").waitFor({ timeout: 60000 });
    assert.equal(await frame.locator("#logout").isVisible(), false);
    await page
      .getByRole("link", { name: "ประกาศ Discord", exact: true })
      .waitFor();
    await frame
      .locator("#document-select")
      .selectOption("477f9ea218fd79d981276b09");
    const sources = [];
    for (const language of ["th", "en", "ja", "zh", "ko", "vi"]) {
      await frame.locator(`[data-lang="${language}"]`).click();
      const expected =
        state.documents["477f9ea218fd79d981276b09"].variants[language].files[0];
      await frame.locator(`#preview-files img[src$="/${expected}"]`).waitFor();
      await frame.locator("#preview-files img").waitFor();
      await frame.locator("#preview-files img").evaluate((image) =>
        image.complete
          ? image.naturalWidth > 0
            ? null
            : Promise.reject(new Error("Image failed to load"))
          : new Promise((resolve, reject) => {
              image.onload = resolve;
              image.onerror = () => reject(new Error("Image failed to load"));
            }),
      );
      sources.push(
        await frame.locator("#preview-files img").getAttribute("src"),
      );
    }
    assert.equal(new Set(sources).size, 6);
    // Create, upload, save and delete an isolated QA draft through the website.
    await frame.locator("#new-document").click();
    await frame.locator("#title").fill("Temporary admin integration QA");
    await frame.locator("#source-mode").click();
    await frame.locator("#source").fill("# Admin integration test");
    await frame
      .locator("#upload")
      .setInputFiles(path.join(__dirname, "../data-local/samples/en.png"));
    await frame
      .locator("#files")
      .getByText("en.png", { exact: true })
      .waitFor();
    await frame.locator("#save").click();
    await frame.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    const testId = await frame.locator("#document-select").inputValue();
    assert.match(testId, /^[a-f0-9]{24}$/);
    await context.clearCookies();
    await frame
      .locator("#source")
      .fill("# Admin integration test\n\nUNSAVED ADMIN TEXT");
    await frame.locator("#retry-admin-session").waitFor();
    await context.addCookies([sessionCookie]);
    await frame.locator("#retry-admin-session").click();
    await frame.locator("#source-mode").waitFor();
    await frame.locator("#source-mode").click();
    assert.ok(
      (await frame.locator("#source").inputValue()).includes(
        "UNSAVED ADMIN TEXT",
      ),
    );
    await frame.locator("#delete").click();
    await frame
      .locator(`[data-doc="${testId}"]`)
      .waitFor({ state: "detached" });
    await frame
      .locator("#document-select")
      .selectOption("477f9ea218fd79d981276b09");
    await frame.locator('[data-lang="en"]').click();
    await frame.locator("#preview-text h1").waitFor();
    for (const theme of ["dark", "light"]) {
      await frame
        .locator("html")
        .evaluate(() =>
          window.dispatchEvent(
            new PageTransitionEvent("pagehide", { persisted: true }),
          ),
        );
      await page.evaluate(
        (theme) => (document.documentElement.dataset.theme = theme),
        theme,
      );
      const host = await page.evaluate(() => ({
        canvas: getComputedStyle(document.body).backgroundColor,
        font: getComputedStyle(document.body).fontFamily,
      }));
      await frame.locator("html").evaluate(
        (element, theme) =>
          new Promise((resolve) => {
            const check = () =>
              element.dataset.theme === theme
                ? resolve()
                : requestAnimationFrame(check);
            check();
          }),
        theme,
      );
      const embedded = await frame.locator("html").evaluate((element) => ({
        canvas: getComputedStyle(element).backgroundColor,
        font: getComputedStyle(element).fontFamily,
      }));
      assert.deepEqual(embedded, host);
      await page.screenshot({
        path: path.join(
          __dirname,
          `../data-local/screenshots/store-admin-${base.startsWith("https") ? "live" : "staged"}-${theme}.png`,
        ),
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.equal(
      await frame
        .locator("html")
        .evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: path.join(
        __dirname,
        `../data-local/screenshots/store-admin-${base.startsWith("https") ? "live" : "staged"}-mobile.png`,
      ),
      fullPage: true,
    });
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        websiteAdminQA: "passed",
        base,
        adminOnly: true,
        iframeAssets: true,
        sixLanguageImages: true,
        uploadSaveDelete: true,
        expiredSessionKeepsDraft: true,
        hostFontAndBothThemes: true,
        mobileWidth: true,
        noBrowserErrors: true,
      }),
    );
  } catch (error) {
    if (qaPage)
      await qaPage.screenshot({
        path: path.join(
          __dirname,
          "../data-local/screenshots/store-admin-failure.png",
        ),
        fullPage: true,
      });
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
