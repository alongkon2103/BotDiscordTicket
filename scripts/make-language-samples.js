// Generate small, unmistakably different image fixtures for the private test post.
const { chromium } = require("@playwright/test");
const path = require("node:path"),
  fs = require("node:fs/promises");
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 360 },
      deviceScaleFactor: 1,
    });
    const entries = [
      ["th", "TH · ไทย", "ข้อความและรูปภาษาไทย", "#13725e"],
      ["en", "EN · English", "Text and image in English", "#244f83"],
      ["ja", "JP · 日本語", "日本語のお知らせと画像", "#9c3935"],
      ["zh", "CN · 中文", "中文公告与图片", "#915e1b"],
      ["ko", "KR · 한국어", "한국어 안내 및 이미지", "#55477f"],
      ["vi", "VN · Tiếng Việt", "Thông báo và hình ảnh tiếng Việt", "#1d7779"],
    ];
    await fs.mkdir(path.join(__dirname, "../data-local/samples"), {
      recursive: true,
    });
    for (const [lang, title, caption, color] of entries) {
      await page.setContent(
        `<html><body style="margin:0;width:960px;height:360px;background:${color};color:white;font-family:Segoe UI,sans-serif;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;padding:58px"><div style="font-size:16px;opacity:.8">A CLASS STORE · PRIVATE TEST</div><h1 style="font-size:56px;margin:18px 0 12px">${title}</h1><div style="font-size:27px">${caption}</div></body></html>`,
      );
      await page.screenshot({
        path: path.join(__dirname, `../data-local/samples/${lang}.png`),
      });
    }
    console.log("Created six language image fixtures");
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
