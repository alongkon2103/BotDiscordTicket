const test = require("node:test"),
  assert = require("node:assert/strict");
const { buildReaderModal, readerPages } = require("../lib/multilingual/modal");
function snapshot(content) {
  return {
    id: "a".repeat(24),
    document: {
      title: "ประกาศทดสอบ".repeat(15),
      variants: { en: { content, files: [] } },
    },
    languages: ["en"],
  };
}
test("read-only modal preserves markdown, has a safe title and no form input or file controls", () => {
  const text = "# Heading\n\n__Underline__ **Bold** ||Spoiler|| 🙂";
  const modal = buildReaderModal(snapshot(text), "en", "123456789012345678", 0);
  assert.equal(modal.components[0].content, text);
  assert.ok(modal.title.length <= 45);
  assert.ok(modal.custom_id.length <= 100);
  assert.deepEqual(
    modal.components.map((c) => c.type),
    [10],
  );
  const privateTitle = "PRIVATE_CUSTOMER_CAMPAIGN_123";
  const privateSnapshot = snapshot(text);
  privateSnapshot.document.title = privateTitle;
  assert.ok(
    !JSON.stringify(buildReaderModal(privateSnapshot, "en", "reader")).includes(
      privateTitle,
    ),
  );
});
test("long markdown pages and file-only variants never exceed the modal text limit or lose content", () => {
  const s = snapshot("```js\n" + "const a = 1;\n".repeat(600) + "```");
  const pages = readerPages(s, "en");
  assert.ok(pages.length > 1);
  for (let i = 0; i < pages.length; i++) {
    const modal = buildReaderModal(s, "en", "reader", i);
    assert.ok(modal.components[0].content.length <= 4000);
    assert.equal((pages[i].match(/```/g) || []).length, 2);
  }
  const fileOnly = snapshot("");
  fileOnly.document.variants.en.files = ["b".repeat(24)];
  assert.match(
    buildReaderModal(fileOnly, "en", "reader", 0).components[0].content,
    /ไฟล์|attachments/,
  );
});
