// Isolated local browser QA; generated clips contain no customer content.
const { chromium, expect } = require("@playwright/test");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage(),
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const sampleDir = path.join(__dirname, "../data-local/samples");
    await fs.mkdir(sampleDir, { recursive: true });
    for (const lang of ["th", "en"]) {
      const bytes = await page.evaluate(async (lang) => {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 90;
        const context = canvas.getContext("2d"),
          stream = canvas.captureStream(12);
        const recorder = new MediaRecorder(stream, {
            mimeType: "video/webm;codecs=vp8",
          }),
          chunks = [];
        recorder.ondataavailable = (e) => chunks.push(e.data);
        const result = new Promise(
          (resolve) =>
            (recorder.onstop = async () =>
              resolve(
                Array.from(
                  new Uint8Array(await new Blob(chunks).arrayBuffer()),
                ),
              )),
        );
        recorder.start();
        const interval = setInterval(() => {
          context.fillStyle = lang === "th" ? "#1c506b" : "#576525";
          context.fillRect(0, 0, 160, 90);
          context.fillStyle = "#fff";
          context.font = "20px sans-serif";
          context.fillText("QA " + lang.toUpperCase(), 35, 55);
        }, 80);
        await new Promise((resolve) => setTimeout(resolve, 700));
        recorder.stop();
        clearInterval(interval);
        stream.getTracks().forEach((track) => track.stop());
        return result;
      }, lang);
      await fs.writeFile(
        path.join(sampleDir, lang + ".webm"),
        Buffer.from(bytes),
      );
    }
    await page.goto("http://127.0.0.1:3711");
    await page
      .locator("#password")
      .fill((await fs.readFile("data-local/dev/password.txt", "utf8")).trim());
    await page.locator("#login-button").click();
    await page.locator("#new-document").click();
    await page.locator("#title").fill("Per-language video QA");
    const sources = [];
    for (const lang of ["th", "en"]) {
      await page.locator(`[data-lang="${lang}"]`).click();
      await page.locator("#source-mode").click();
      await page.locator("#source").fill("Video " + lang.toUpperCase());
      await page
        .locator("#upload")
        .setInputFiles(path.join(sampleDir, lang + ".webm"));
      const video = page.locator("#preview-files video");
      await expect(video).toHaveAttribute("controls", "");
      await expect(video).toHaveAttribute("playsinline", "");
      await video.evaluate((v) =>
        v.readyState >= 1
          ? null
          : new Promise((resolve, reject) => {
              v.onloadedmetadata = resolve;
              v.onerror = () => reject(new Error("Video metadata failed"));
            }),
      );
      assert.equal(await video.evaluate((v) => v.videoWidth), 160);
      await video.evaluate((v) => v.play());
      await expect
        .poll(() => video.evaluate((v) => v.currentTime))
        .toBeGreaterThan(0);
      const src = await video.getAttribute("src");
      sources.push(src);
      const range = await page.request.get("http://127.0.0.1:3711" + src, {
        headers: { range: "bytes=0-15" },
      });
      assert.equal(range.status(), 206);
      assert.equal((await range.body()).length, 16);
      await video.evaluate((v) => {
        v.pause();
        v.currentTime = 0.2;
        v.dataset.qaInstance = "original";
      });
      await page
        .locator("#source")
        .fill("Caption updated " + lang.toUpperCase());
      await expect(page.locator("#preview-text")).toContainText(
        "Caption updated",
      );
      assert.equal(await video.getAttribute("data-qa-instance"), "original");
      assert.ok((await video.evaluate((v) => v.currentTime)) >= 0.19);
    }
    assert.notEqual(sources[0], sources[1]);
    await page.locator("#save").click();
    await page.getByText("บันทึกแล้ว", { exact: true }).waitFor();
    const id = await page
      .locator(".document-item.selected")
      .getAttribute("data-doc");
    await page.reload();
    await page.locator(`[data-doc="${id}"]`).click();
    for (const [index, lang] of ["th", "en"].entries()) {
      await page.locator(`[data-lang="${lang}"]`).click();
      await expect(page.locator("#preview-files video")).toHaveAttribute(
        "src",
        sources[index],
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        videoBrowser: "passed",
        perLanguage: true,
        playback: true,
        rangeRequests: true,
        savedReload: true,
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
