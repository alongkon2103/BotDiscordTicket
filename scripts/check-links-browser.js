const { chromium, expect } = require("@playwright/test"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:3711");
    await page
      .locator("#password")
      .fill((await fs.readFile("data-local/dev/password.txt", "utf8")).trim());
    await page.locator("#login-button").click();
    await page.locator("#new-document").click();
    await page.locator("#title").fill("URL rendering regression");
    const url = "https://aclassstore.com/products/ac-magnet",
      code = "`[" + url + "](" + url + ")`",
      text =
        "**ORDER NOW!**  \n" +
        url +
        "\n" +
        url +
        "\n[ซื้อเลย](" +
        url +
        ")\n\n" +
        code;
    for (const lang of ["th", "en", "ja", "zh", "ko", "vi"]) {
      await page.locator('[data-lang="' + lang + '"]').click();
      await page.locator("#source-mode").click();
      await page.locator("#source").fill(text);
      await page.locator("#rich-mode").click();
      await page.locator(".tiptap").press("Control+End");
      await page.locator(".tiptap").press("Enter");
      await page.locator(".tiptap").press("x");
      await page.locator("#source-mode").click();
      const value = await page.locator("#source").inputValue();
      assert.equal(value.split("[" + url + "](" + url + ")").length - 1, 1);
      assert.ok(value.includes("[ซื้อเลย](" + url + ")"));
      assert.ok(value.includes(code));
      await expect(
        page.locator('#preview-text a[href="' + url + '"]'),
      ).toHaveCount(3);
    }
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    const session = await (
        await page.request.get("http://127.0.0.1:3711/api/session")
      ).json(),
      state = await (
        await page.request.get("http://127.0.0.1:3711/api/state")
      ).json();
    const doc = Object.values(state.documents)
      .filter((d) => d.title === "URL rendering regression")
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const response = await page.request.post(
      "http://127.0.0.1:3711/api/preview",
      { headers: { "x-csrf-token": session.csrf }, data: doc },
    );
    assert.equal(response.status(), 200);
    const preview = await response.json();
    for (const lang of doc.languageOrder) {
      assert.equal(
        preview.chunks[lang].join("").split("[" + url + "](" + url + ")")
          .length - 1,
        1,
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        linksBrowser: "passed",
        sixLanguages: true,
        autolinkRoundtrip: true,
        namedLinks: true,
        codePreserved: true,
        previewMatchesSavedSource: true,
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
