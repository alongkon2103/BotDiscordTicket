// Browser regression check of the embedded UI, using the isolated local console.
const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  path = require("node:path");
async function main() {
  const root = "http://127.0.0.1:3711",
    prefix = "/api/admin/discord-studio";
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const context = await browser.newContext({
        viewport: { width: 1250, height: 950 },
      }),
      page = await context.newPage();
    const password = (
      await fs.readFile(
        path.join(__dirname, "../data-local/dev/password.txt"),
        "utf8",
      )
    ).trim();
    const initial = await (
      await context.request.get(root + "/api/session")
    ).json();
    const login = await context.request.post(root + "/api/login", {
      headers: { "x-csrf-token": initial.csrf },
      data: { password },
    });
    assert.equal(login.status(), 200);
    let expired = false,
      failBootstrap = false,
      bootstrapCalls = 0;
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    page.on("response", async (response) => {
      if (response.status() >= 400 && response.status() !== 401)
        console.log(
          "QA response",
          new URL(response.url()).pathname,
          response.status(),
          (await response.text()).slice(0, 220),
        );
    });
    await page.route("**" + prefix + "/**", async (route) => {
      const url = new URL(route.request().url()),
        relative = url.pathname.slice(prefix.length);
      if (relative.startsWith("/api/") && expired)
        return route.fulfill({
          status: 401,
          json: { error: "Session expired", code: "SESSION_EXPIRED" },
        });
      if (relative === "/api/bootstrap") {
        bootstrapCalls++;
        if (failBootstrap) {
          failBootstrap = false;
          return route.fulfill({
            status: 502,
            json: { error: "Test reconnect failure" },
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const target = relative.startsWith("/ui/") ? relative.slice(3) : relative;
      await route.continue({ url: root + target + url.search });
    });
    await page.goto(root + prefix + "/ui/index.html");
    await page.locator("#new-document").waitFor();
    assert.equal(await page.locator("#logout").isVisible(), false);
    assert.equal(await page.locator(".wordmark").count(), 0);
    await page.locator("#new-document").click();
    await page.locator("#title").fill("Embedded image QA");
    await page.locator("#source-mode").click();
    for (const language of ["th", "en"]) {
      await page.locator(`[data-lang="${language}"]`).click();
      await page
        .locator("#source")
        .fill(language === "th" ? "# รูปของภาษาไทย" : "# English image");
      await page
        .locator("#upload")
        .setInputFiles(
          path.join(__dirname, `../data-local/samples/${language}.png`),
        );
      await page
        .locator("#files")
        .getByText(language + ".png", { exact: true })
        .waitFor();
      await page.waitForFunction(
        () => document.querySelector("#preview-files img")?.naturalWidth > 0,
      );
    }
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    const marker = "UNSAVED DRAFT SURVIVES FAILED RECONNECT";
    expired = true;
    await page.locator("#source").fill("# English image\n\n" + marker);
    await page.locator("#retry-admin-session").waitFor();
    expired = false;
    failBootstrap = true;
    const before = bootstrapCalls;
    await page.locator("#retry-admin-session").click();
    await page
      .locator("#toast")
      .filter({ hasText: "Test reconnect failure" })
      .waitFor();
    await page.waitForFunction(
      () => !document.querySelector("#retry-admin-session").disabled,
    );
    await page.locator("#retry-admin-session").evaluate((button) => {
      button.click();
      button.click();
    });
    await page.locator("#source-mode").waitFor();
    await page.locator("#source-mode").click();
    assert.ok((await page.locator("#source").inputValue()).includes(marker));
    assert.equal(bootstrapCalls - before, 2);
    await page.locator("#preview-files img").waitFor();
    await page.screenshot({
      path: path.join(
        __dirname,
        "../data-local/screenshots/console-embedded.png",
      ),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        embeddedBrowser: "passed",
        languageImageUploads: true,
        relativeAssets: true,
        failedReconnectKeepsDraft: true,
        singleReconnect: true,
        mobileWidth: true,
      }),
    );
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
