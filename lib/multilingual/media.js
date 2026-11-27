const path = require("node:path");
const { fail } = require("./model");
function inspectUpload(file) {
  if (!file || !file.buffer.length) fail("Choose a non-empty file");
  const ext = path.extname(file.originalname).toLowerCase(),
    b = file.buffer;
  const image =
    ext === ".png" &&
    b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      ? "image/png"
      : [".jpg", ".jpeg"].includes(ext) &&
          b[0] === 255 &&
          b[1] === 216 &&
          b[2] === 255
        ? "image/jpeg"
        : ext === ".gif" && /^GIF8[79]a$/.test(b.subarray(0, 6).toString())
          ? "image/gif"
          : ext === ".webp" &&
              b.subarray(0, 4).toString() === "RIFF" &&
              b.subarray(8, 12).toString() === "WEBP"
            ? "image/webp"
            : null;
  let type = image;
  if (ext === ".pdf" && b.subarray(0, 5).toString() === "%PDF-")
    type = "application/pdf";
  if (ext === ".zip" && b[0] === 80 && b[1] === 75 && [3, 5, 7].includes(b[2]))
    type = "application/zip";
  if ([".txt", ".csv", ".json", ".md"].includes(ext) && !b.includes(0))
    type = "text/plain";
  if (!type)
    fail(
      "Unsupported file or file contents do not match its extension. Use PNG, JPG, GIF, WebP, PDF, ZIP, TXT, CSV, JSON or MD.",
    );
  const name = path
    .basename(file.originalname)
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "_")
    .slice(0, 120);
  return { name, type, size: b.length };
}
module.exports = { inspectUpload };
