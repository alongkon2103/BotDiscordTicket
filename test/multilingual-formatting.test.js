const test = require("node:test"),
  assert = require("node:assert/strict");
const { validateDocument, splitContent } = require("../lib/multilingual/model");
const url = "https://aclassstore.com/products/ac-magnet";
const wrapped = `[${url}](${url})`;
test("self-labelled URL links use the same plain URL in stored drafts and outgoing chunks", () => {
  const input = `**ORDER NOW!**  \n${wrapped}\n${wrapped}\n\n<@&834717275327037450> @everyone `;
  const expected = input.replaceAll(wrapped, "<" + url + ">");
  assert.equal(
    validateDocument({
      title: "AC Magnet",
      variants: { th: { content: input } },
    }).variants.th.content,
    expected,
  );
  assert.deepEqual(splitContent(input), [expected]);
  const long = Array.from({ length: 60 }, () => wrapped).join("\n");
  const chunks = splitContent(long);
  assert.ok(chunks.every((x) => x.length <= 2000));
  assert.equal(chunks.join(""), long.replaceAll(wrapped, "<" + url + ">"));
});
test("link normalization preserves named links, code, escapes, angle URLs, line spacing and mentions", async () => {
  const { normalizeDiscordLinks } =
    await import("../shared/discord-formatting.mjs");
  for (const text of [
    `[ORDER NOW](${url})`,
    `[https://other.test](${url})`,
    "`" + wrapped + "`",
    "```md\n" + wrapped + "\n```",
    "```md\n" + wrapped,
    "\\" + wrapped,
    "<" + url + ">",
    "before\n\n<@&834717275327037450> @everyone",
    "    " + wrapped,
  ]) {
    assert.equal(
      normalizeDiscordLinks(text),
      text === "    " + wrapped ? "    <" + url + ">" : text,
      text,
    );
  }
  for (const text of [
    `**${wrapped}**`,
    `__${wrapped}__`,
    `||${wrapped}||`,
    wrapped + "\n\n" + wrapped,
  ])
    assert.equal(
      normalizeDiscordLinks(text),
      text.replaceAll(wrapped, "<" + url + ">"),
    );
  const nested = "https://example.test/a_(b)?x=1&y=2";
  assert.equal(
    normalizeDiscordLinks(`[${nested}](${nested})`),
    "<" + nested + ">",
  );
});

test("self-links retain their URL boundaries and fit wholly in one Discord chunk", async () => {
  const { normalizeDiscordLinks } =
    await import("../shared/discord-formatting.mjs");
  assert.equal(normalizeDiscordLinks(wrapped + "/more"), "<" + url + ">/more");
  assert.equal(
    normalizeDiscordLinks(wrapped + wrapped),
    "<" + url + "><" + url + ">",
  );
  const longUrl = "https://example.test/" + "x".repeat(1680),
    input = "p".repeat(500) + " " + `[${longUrl}](${longUrl})`;
  assert.ok(
    splitContent(input).some((chunk) => chunk.includes("<" + longUrl + ">")),
  );
  const oversized = "https://example.test/" + "x".repeat(2000);
  assert.throws(
    () => splitContent(`[${oversized}](${oversized})`),
    /indivisible|too long/,
  );
  for (const value of ["> ```txt\n> " + wrapped, "- ```txt\n  " + wrapped])
    assert.equal(normalizeDiscordLinks(value), value);
  for (const [prefix, indent] of [
    ["> ", "> "],
    ["- ", "  "],
  ]) {
    const source =
      prefix +
      wrapped +
      "\n" +
      indent +
      "\n" +
      indent +
      "```txt\n" +
      indent +
      wrapped;
    assert.equal(
      normalizeDiscordLinks(source),
      source.replace(wrapped, "<" + url + ">"),
    );
    const complete = source + "\n" + indent + "```\n" + indent + wrapped;
    assert.equal(
      normalizeDiscordLinks(complete),
      prefix +
        "<" +
        url +
        ">\n" +
        indent +
        "\n" +
        indent +
        "```txt\n" +
        indent +
        wrapped +
        "\n" +
        indent +
        "```\n" +
        indent +
        "<" +
        url +
        ">",
    );
  }
  const uppercase = "HTTPS://example.test/" + "x".repeat(1680);
  assert.ok(
    splitContent("x".repeat(500) + " " + `[${uppercase}](${uppercase})`).some(
      (chunk) => chunk.includes("<" + uppercase + ">"),
    ),
  );
});
