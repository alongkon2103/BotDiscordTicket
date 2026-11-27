const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateDocument,
  splitContent,
  LANGUAGES,
} = require("../lib/multilingual/model");
const draft = () => ({
  title: "Welcome",
  defaultLanguage: "th",
  languageOrder: ["th", "en", "ja", "zh", "ko", "vi"],
  variants: {
    th: { content: "สวัสดี" },
    en: { content: "Hello", emoji: "<:hello:123456789012345678>" },
  },
});
test("six manual variants, ordered languages and default validation", () => {
  assert.equal(LANGUAGES.length, 6);
  const doc = validateDocument(draft());
  assert.equal(doc.variants.en.emoji, "<:hello:123456789012345678>");
  assert.equal(doc.variants.ja.content, "");
  assert.throws(
    () => validateDocument({ ...draft(), languageOrder: ["th", "th"] }),
    /language/i,
  );
  assert.throws(
    () => validateDocument({ ...draft(), defaultLanguage: "xx" }),
    /language/i,
  );
});
test("Unicode and formatting stay balanced across ordinary Discord messages", () => {
  for (const text of [
    "🙂".repeat(2100),
    "**" + "ข้อความ ".repeat(700) + "**",
    "```js\n" + "const a = 1;\n".repeat(500) + "```",
    "[read more](https://example.com)\n".repeat(150),
  ]) {
    const chunks = splitContent(text);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 2000));
    assert.ok(chunks.every((c) => !/[\uD800-\uDBFF]$/.test(c)));
    if (text.startsWith("```"))
      assert.ok(chunks.every((c) => (c.match(/```/g) || []).length === 2));
    if (text.startsWith("**"))
      assert.ok(chunks.every((c) => (c.match(/\*\*/g) || []).length === 2));
  }
});
test("empty drafts are allowed, malformed media references and oversized content are rejected", () => {
  assert.equal(
    validateDocument({ ...draft(), variants: {} }).variants.th.content,
    "",
  );
  assert.throws(
    () =>
      validateDocument({
        ...draft(),
        variants: { th: { content: "x".repeat(50001) } },
      }),
    /long/i,
  );
  assert.throws(
    () =>
      validateDocument({
        ...draft(),
        variants: { th: { content: "x", files: ["../secret"] } },
      }),
    /file/i,
  );
});
test("short source is exact and long paragraphs split at existing line boundaries", () => {
  for (const text of [
    "Price is 2 * 3",
    "__underline__ ||hidden||",
    "unclosed ** text",
  ])
    assert.deepEqual(splitContent(text), [text]);
  const first = "x".repeat(1997) + "\n\n",
    second = "word ".repeat(100);
  assert.equal(splitContent(first + second)[0], first);
});
