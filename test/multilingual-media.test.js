const test = require("node:test"),
  assert = require("node:assert/strict");
const { inspectUpload } = require("../lib/multilingual/media");
const atom = (name, data) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + data.length);
  return Buffer.concat([size, Buffer.from(name), data]);
};
const movie = Buffer.concat([
  atom(
    "moov",
    atom(
      "trak",
      atom(
        "mdia",
        atom("hdlr", Buffer.concat([Buffer.alloc(8), Buffer.from("vide")])),
      ),
    ),
  ),
  atom("mdat", Buffer.from([1])),
]);
const header = (brand) =>
  Buffer.concat([
    Buffer.from("0000001866747970", "hex"),
    Buffer.from(brand),
    Buffer.alloc(4),
    Buffer.from(brand),
    Buffer.from("mp42"),
  ]);
const iso = (brand) => Buffer.concat([header(brand), movie]);
test("MP4, MOV and WebM uploads retain video types and filenames", () => {
  for (const [name, buffer, type] of [
    ["announcement.mp4", iso("isom"), "video/mp4"],
    ["ประกาศ.MOV", iso("qt  "), "video/quicktime"],
    ["legacy.mov", movie, "video/quicktime"],
    [
      "prefixed.mp4",
      Buffer.concat([atom("free", Buffer.alloc(0)), iso("isom")]),
      "video/mp4",
    ],
    [
      "english.webm",
      Buffer.from("1a45dfa38b4282847765626d42878104", "hex"),
      "video/webm",
    ],
  ])
    assert.deepEqual(inspectUpload({ originalname: name, buffer }), {
      name,
      type,
      size: buffer.length,
    });
});
test("renamed scripts, non-video containers and truncated video headers are rejected", () => {
  for (const [name, buffer] of [
    ["bad.mp4", Buffer.from("<script>not video</script>")],
    [
      "audio.mp4",
      Buffer.from(
        iso("M4A ")
          .toString("hex")
          .replace(
            Buffer.from("vide").toString("hex"),
            Buffer.from("soun").toString("hex"),
          ),
        "hex",
      ),
    ],
    ["bare.mp4", header("isom")],
    ["short.mp4", iso("isom").subarray(0, 12)],
    ["mkv.webm", Buffer.from("1a45dfa38f4282886d6174726f736b61", "hex")],
    ["bad.mov", Buffer.alloc(24)],
  ])
    assert.throws(
      () => inspectUpload({ originalname: name, buffer }),
      /Unsupported/,
    );
});
