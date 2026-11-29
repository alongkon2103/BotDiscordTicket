const path = require("node:path");
const { fail } = require("./model");
// Read container boxes without decoding or transcoding customer media.
function movieBoxes(buffer, from = 0, end = buffer.length) {
  const boxes = [];
  for (let offset = from; offset < end;) {
    if (offset + 8 > end || boxes.length >= 10000) return null;
    let size = buffer.readUInt32BE(offset),
      header = 8;
    if (size === 1) {
      if (offset + 16 > end) return null;
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large > BigInt(end - offset)) return null;
      size = Number(large);
      header = 16;
    } else if (size === 0) size = end - offset;
    if (size < header || size > end - offset) return null;
    boxes.push({
      type: buffer.toString("ascii", offset + 4, offset + 8),
      from: offset + header,
      end: offset + size,
    });
    offset += size;
  }
  return boxes;
}
function videoMovie(buffer, boxes) {
  const children = (box) => movieBoxes(buffer, box.from, box.end) || [];
  return (
    boxes.some((box) => box.type === "mdat" && box.end > box.from) &&
    boxes
      .filter((box) => box.type === "moov")
      .some((moov) =>
        children(moov)
          .filter((box) => box.type === "trak")
          .some((trak) =>
            children(trak)
              .filter((box) => box.type === "mdia")
              .some((mdia) =>
                children(mdia).some(
                  (box) =>
                    box.type === "hdlr" &&
                    box.end - box.from >= 12 &&
                    buffer.toString("ascii", box.from + 8, box.from + 12) ===
                      "vide",
                ),
              ),
          ),
      )
  );
}
function videoType(ext, buffer) {
  if ([".mp4", ".mov"].includes(ext)) {
    const boxes = movieBoxes(buffer),
      ftyp = boxes?.find((box) => box.type === "ftyp");
    if (!boxes || !videoMovie(buffer, boxes)) return null;
    if (!ftyp) return ext === ".mov" ? "video/quicktime" : null;
    if (ftyp.end - ftyp.from < 8 || (ftyp.end - ftyp.from) % 4) return null;
    const brands = [buffer.toString("ascii", ftyp.from, ftyp.from + 4)];
    for (let offset = ftyp.from + 8; offset < ftyp.end; offset += 4)
      brands.push(buffer.toString("ascii", offset, offset + 4));
    if (
      brands.some((brand) =>
        [
          "isom",
          "iso2",
          "iso3",
          "iso4",
          "iso5",
          "iso6",
          "mp41",
          "mp42",
          "avc1",
          "hvc1",
          "hev1",
          "av01",
          "M4V ",
          "qt  ",
        ].includes(brand),
      )
    )
      return ext === ".mov" ? "video/quicktime" : "video/mp4";
  }
  if (
    ext === ".webm" &&
    buffer.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex")) &&
    buffer.subarray(4, 4096).includes(Buffer.from("4282847765626d", "hex"))
  )
    return "video/webm";
  return null;
}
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
  let type = image || videoType(ext, b);
  if (ext === ".pdf" && b.subarray(0, 5).toString() === "%PDF-")
    type = "application/pdf";
  if (ext === ".zip" && b[0] === 80 && b[1] === 75 && [3, 5, 7].includes(b[2]))
    type = "application/zip";
  if ([".txt", ".csv", ".json", ".md"].includes(ext) && !b.includes(0))
    type = "text/plain";
  if (!type)
    fail(
      "Unsupported file or file contents do not match its extension. Use PNG, JPG, GIF, WebP, MP4, MOV, WebM, PDF, ZIP, TXT, CSV, JSON or MD.",
    );
  const name = path
    .basename(file.originalname)
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "_")
    .slice(0, 120);
  return { name, type, size: b.length };
}
module.exports = { inspectUpload };
