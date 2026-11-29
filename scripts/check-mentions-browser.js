const { chromium, expect } = require("@playwright/test");
const fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
        viewport: { width: 1450, height: 1050 },
      }),
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("http://127.0.0.1:3711");
    await page
      .locator("#password")
      .fill((await fs.readFile("data-local/dev/password.txt", "utf8")).trim());
    await page.locator("#login-button").click();
    await page.locator("#new-document").click();
    await page.locator("#title").fill("Mention regression QA");
    const role = "<@&123456789012345678>",
      member = "<@223456789012345678>",
      channel = "<#123456789012345678>";
    await page.locator(".tiptap").fill("สนใจร่วมทีม @Mem");
    await page
      .locator(".mention-option")
      .filter({ hasText: "@▸ Member" })
      .click();
    await expect(page.locator(".tiptap [data-discord-token]")).toHaveText(
      "@▸ Member",
    );
    await page.locator("#source-mode").click();
    assert.ok((await page.locator("#source").inputValue()).includes(role));
    await page.locator("#rich-mode").click();
    await expect(page.locator(".tiptap [data-discord-token]")).toHaveText(
      "@▸ Member",
    );
    await expect(page.locator("#preview-text .discord-mention")).toHaveText(
      "@▸ Member",
    );
    await page.locator("#source-mode").click();
    await page.locator("#source").fill("ก่อนหน้า @everyone");
    await page.locator("#rich-mode").click();
    await page.locator(".tiptap").press("Control+End");
    await page.locator("#mention-picker").click();
    await page.locator(".mention-search").fill("Alex");
    await page.locator(".mention-option").filter({ hasText: "@Alex" }).click();
    await page.locator("#source-mode").click();
    assert.equal(
      await page.locator("#source").inputValue(),
      "ก่อนหน้า @everyone" + member + " ",
    );
    await page.locator("#source").fill("@");
    await page
      .locator("#source")
      .evaluate((el) =>
        el.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            keyCode: 229,
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
    assert.equal(await page.locator("#source").inputValue(), "@");
    await page.locator("#mention-picker").click();
    await page
      .locator(".mention-search")
      .evaluate((el) =>
        el.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
    assert.equal(await page.locator("#source").inputValue(), "@");
    await page.locator(".mention-close").click();
    await page.locator("#source").fill("สมาชิก @Al");
    await page.locator(".mention-option").filter({ hasText: "@Alex" }).click();
    assert.equal(
      await page.locator("#source").inputValue(),
      "สมาชิก " + member + " ",
    );
    await page.locator("#source").fill("อ่านที่ #multi");
    await page
      .locator(".mention-option")
      .filter({ hasText: "#multilingual-test" })
      .click();
    assert.equal(
      await page.locator("#source").inputValue(),
      "อ่านที่ " + channel + " ",
    );
    await page.locator("#source").fill("@every");
    await page.locator("#source").press("Enter");
    assert.equal(await page.locator("#source").inputValue(), "@everyone ");
    await expect(page.locator("#mention-popup")).toBeHidden();
    await page.locator("#source").fill("ทดสอบ " + role);
    await page.locator("#mention-picker").click();
    await page.locator(".mention-search").fill("Alex");
    await page.locator(".mention-option").filter({ hasText: "@Alex" }).click();
    assert.ok((await page.locator("#source").inputValue()).includes(member));
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    await page.locator("#publish").click();
    await page.locator("#ping").waitFor();
    assert.equal(await page.locator("#ping").isChecked(), true);
    await page.locator("#modal [data-close]").first().click();
    await page.locator("#source").fill("`@everyone`");
    await expect(page.locator("#mention-popup")).toBeHidden();
    await page.waitForTimeout(350);
    assert.equal(
      await page.locator("#preview-text .discord-mention").count(),
      0,
    );
    await page.locator("#source").fill("someone@here");
    await page.waitForTimeout(350);
    assert.equal(
      await page.locator("#preview-text .discord-mention").count(),
      0,
    );
    await page.locator("#rich-mode").click();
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
        mentionBrowser: "passed",
        richMarkdownRoundtrip: true,
        roles: true,
        members: true,
        channels: true,
        broadcasts: true,
        notificationDefault: true,
        codeExclusion: true,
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
