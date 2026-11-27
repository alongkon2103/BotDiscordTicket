const { chromium } = require("@playwright/test");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function main() {
  const url = process.env.CONSOLE_TEST_URL || "http://127.0.0.1:3711";
  const password = (
    await fs.readFile(
      process.env.CONSOLE_PASSWORD_FILE ||
        path.join(__dirname, "../data-local/dev/password.txt"),
      "utf8",
    )
  ).trim();
  const browser = await chromium.launch({ channel: "msedge", headless: true }),
    context = await browser.newContext({
      viewport: { width: 1450, height: 1000 },
    }),
    page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  try {
    await page.goto(url);
    await page.locator("#password").fill(password);
    await page.locator("#login-button").click();
    await page.locator("#new-document").waitFor();
    await page.locator("#new-document").click();
    await page.locator("#title").fill("Message Studio · QA");
    await page.locator("#source-mode").click();
    const texts = {
      th: "# ยินดีต้อนรับ\n\nนี่คือ **ข้อความทดสอบ** สำหรับทีมงาน\n__ขีดเส้นใต้__ และ ||ข้อความที่ซ่อน||\n\n- เลือกภาษาจาก dropdown\n- คำแปลเห็นเฉพาะคุณ",
      en: "# Welcome\n\nChoose your language. **Only you** see this translation.",
      ja: "# ようこそ\n\n言語を選択してください。",
      zh: "# 欢迎\n\n请选择您要阅读的语言。",
      ko: "# 환영합니다\n\n원하는 언어를 선택하세요.",
      vi: "# Chào mừng\n\nHãy chọn ngôn ngữ bạn muốn đọc.",
    };
    for (const [lang, text] of Object.entries(texts)) {
      await page.locator(`[data-lang="${lang}"]`).click();
      await page.locator("#source").fill(text);
    }
    await page.locator('[data-lang="th"]').click();
    await page.waitForTimeout(500);
    await page.locator("#preview-text u").waitFor();
    await page.locator("#preview-text .spoiler-preview").waitFor();
    await page.locator("#rich-mode").click();
    assert.equal(await page.locator(".tiptap u").innerText(), "ขีดเส้นใต้");
    await page.locator("#source-mode").click();
    assert.equal(await page.locator("#source").inputValue(), texts.th);
    // Excluded languages remain editable and previewable.
    await page.locator('[data-enabled="vi"]').uncheck();
    await page.locator('[data-lang="vi"]').click();
    await page.waitForTimeout(500);
    assert.ok(
      (await page.locator("#preview-text").innerText()).includes("Chào mừng"),
    );
    await page.locator('[data-enabled="vi"]').check();
    await page.locator('[data-lang="th"]').click();
    await page
      .locator("#preview-text h1")
      .filter({ hasText: "ยินดีต้อนรับ" })
      .waitFor();
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    await fs.mkdir(path.join(__dirname, "../data-local/screenshots"), {
      recursive: true,
    });
    await page.screenshot({
      path: path.join(
        __dirname,
        "../data-local/screenshots/console-desktop.png",
      ),
      fullPage: true,
    });
    await page.reload();
    await page.locator("#title").waitFor();
    assert.equal(
      await page.locator("#title").inputValue(),
      "Message Studio · QA",
    );
    await page.locator("#logout").click();
    await page.locator("#password").fill(password);
    await page.locator("#login-button").click();
    await page.locator("#new-document").waitFor();
    // Delay save: editing/navigation must be disabled and the draft retained.
    await page.locator("#source-mode").click();
    await page.locator("#source").fill(texts.th + "\n\nSaved safely.");
    await page.route("**/api/documents/*", async (route) => {
      if (route.request().method() === "PUT")
        await new Promise((r) => setTimeout(r, 500));
      await route.continue();
    });
    await page.locator("#save").click();
    assert.equal(
      await page.locator("#document").evaluate((el) => el.inert),
      true,
    );
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    await page.unroute("**/api/documents/*");
    await context.clearCookies();
    await page
      .locator("#source")
      .fill(texts.th + "\n\nUnsaved text survives session expiry.");
    await page.locator("#password").waitFor();
    await page.locator("#password").fill(password);
    await page.locator("#login-button").click();
    await page.locator("#source-mode").waitFor();
    await page.locator("#source-mode").click();
    assert.ok(
      (await page.locator("#source").inputValue()).includes(
        "Unsaved text survives session expiry.",
      ),
    );
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    const selected = await page
      .locator("[data-doc].selected")
      .getAttribute("data-doc");
    await page.route("**/api/preview", async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.continue();
    });
    await page.locator("#publish").click();
    await page.locator("#new-document").click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator("#modal").evaluate((el) => el.open), false);
    await page.unroute("**/api/preview");
    await page.locator(`[data-doc="${selected}"]`).click();
    await page.locator("#source-mode").click();
    await page
      .locator("#preview-text h1")
      .filter({ hasText: "ยินดีต้อนรับ" })
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: path.join(
        __dirname,
        "../data-local/screenshots/console-mobile.png",
      ),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        browser: "passed",
        sixLanguages: true,
        richSourceRoundtrip: true,
        disabledLanguagePreview: true,
        logoutLogin: true,
        saveLock: true,
        responsive: true,
        screenshots: "data-local/screenshots",
      }),
    );
  } catch (error) {
    await fs.mkdir(path.join(__dirname, "../data-local/screenshots"), {
      recursive: true,
    });
    await page.screenshot({
      path: path.join(__dirname, "../data-local/screenshots/failure.png"),
      fullPage: true,
    });
    console.error(
      JSON.stringify({
        pageErrors: errors,
        visibleText: (await page.locator("body").innerText()).slice(0, 1000),
      }),
    );
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
