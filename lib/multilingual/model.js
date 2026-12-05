const {
  normalizeDiscordLinks,
} = require("../../shared/discord-formatting.mjs");
const LANGUAGES = [
  { id: "th", code: "TH", name: "ไทย", emoji: "🇹🇭" },
  { id: "en", code: "EN", name: "English", emoji: "🇬🇧" },
  { id: "ja", code: "JP", name: "日本語", emoji: "🇯🇵" },
  { id: "zh", code: "CN", name: "中文", emoji: "🇨🇳" },
  { id: "ko", code: "KR", name: "한국어", emoji: "🇰🇷" },
  { id: "vi", code: "VN", name: "Tiếng Việt", emoji: "🇻🇳" },
];
const IDS = LANGUAGES.map((l) => l.id);
const ID = /^[a-f0-9]{24}$/;
function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function validateDocument(input) {
  if (!input || typeof input !== "object") fail("Invalid document");
  const title = String(input.title || "").trim();
  if (!title || title.length > 120)
    fail("Title is required (maximum 120 characters)");
  const defaultLanguage = input.defaultLanguage || "th";
  const languageOrder = input.languageOrder || IDS;
  if (
    !IDS.includes(defaultLanguage) ||
    !Array.isArray(languageOrder) ||
    !languageOrder.length ||
    languageOrder.length > 6 ||
    new Set(languageOrder).size !== languageOrder.length ||
    languageOrder.some((id) => !IDS.includes(id)) ||
    !languageOrder.includes(defaultLanguage)
  )
    fail("Invalid language order or default language");
  const variants = {};
  for (const language of LANGUAGES) {
    const v = input.variants?.[language.id] || {};
    const content =
      typeof v.content === "string"
        ? normalizeDiscordLinks(v.content.replace(/\r\n/g, "\n"))
        : "";
    if (content.length > 50000)
      fail("Message is too long (maximum 50,000 characters per language)");
    const emoji = v.emoji === "" ? "" : String(v.emoji || language.emoji);
    if (
      emoji &&
      !/^<a?:\w{2,32}:\d{17,20}>$/.test(emoji) &&
      (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(emoji) ||
        [...emoji].length > 16)
    )
      fail("Invalid dropdown emoji");
    const files = v.files || [];
    if (
      !Array.isArray(files) ||
      files.length > 10 ||
      files.some((id) => typeof id !== "string" || !ID.test(id))
    )
      fail("Invalid file references (maximum ten)");
    variants[language.id] = { content, emoji, files: [...new Set(files)] };
  }
  return {
    title,
    defaultLanguage,
    languageOrder: [...languageOrder],
    variants,
  };
}

// Scan Discord formatting as tokens. Close/reopen formatting at message
// boundaries; links, mentions, emoji and escaped characters stay indivisible.
function splitContent(text, limit = 2000) {
  text = normalizeDiscordLinks(text);
  if (!text) return [""];
  if (text.length <= limit) return [text];
  if (limit < 100) fail("Invalid message limit");
  const tokens =
    text.match(
      /^```[^\n]*\n|```|\\.|<https?:\/\/[^\s>]+>|<a?:\w+:\d+>|<[@#][!&]?\d+>|@everyone\b|@here\b|\[[^\]\n]*\]\([^\s)]*\)|\*\*|__|~~|\|\||`+|\*|_|\n|[^]/gimu,
    ) || [];
  // The regexp's Unicode mode keeps surrogate pairs together.
  let marks = [],
    fence = null,
    body = "",
    prefix = "",
    lineStart = true;
  const chunks = [];
  let paragraphBreak, lineBreak, spaceBreak;
  const close = (m = marks, f = fence) =>
    f !== null ? "\n```" : [...m].reverse().join("");
  const open = () => (fence !== null ? `${fence}\n` : marks.join(""));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    let nextMarks = [...marks],
      nextFence = fence;
    if (token.startsWith("```")) {
      if (fence !== null) nextFence = null;
      else if (lineStart) nextFence = token.trimEnd();
    } else if (fence === null && /^(\*\*|__|~~|\|\||`+|\*|_)$/.test(token)) {
      const inlineCode = nextMarks.find((m) => m.startsWith("`"));
      const isList = token === "*" && lineStart && tokens[i + 1] === " ";
      const wordUnderscore =
        token === "_" &&
        /[\p{L}\p{N}]/u.test(tokens[i - 1] || "") &&
        /[\p{L}\p{N}]/u.test(tokens[i + 1] || "");
      if (!isList && !wordUnderscore && (!inlineCode || inlineCode === token)) {
        const index = nextMarks.lastIndexOf(token);
        if (index >= 0) nextMarks.splice(index, 1);
        else if (tokens.indexOf(token, i + 1) >= 0) nextMarks.push(token);
      }
    }
    if ((prefix + body + token + close(nextMarks, nextFence)).length > limit) {
      if (!body)
        fail("An indivisible link or formatting token is too long for Discord");
      const boundary = [paragraphBreak, lineBreak, spaceBreak].find(
        (b) => b && b.length >= limit * 0.4,
      );
      if (boundary) {
        chunks.push(
          prefix +
            body.slice(0, boundary.length) +
            close(boundary.marks, boundary.fence),
        );
        marks = boundary.marks;
        fence = boundary.fence;
        lineStart = boundary.lineStart;
        body = "";
        prefix = open();
        i = boundary.index;
        paragraphBreak = lineBreak = spaceBreak = null;
        continue;
      }
      chunks.push(prefix + body + close());
      body = "";
      prefix = open();
      paragraphBreak = lineBreak = spaceBreak = null;
      if ((prefix + token + close(nextMarks, nextFence)).length > limit)
        fail("A link or formatting token is too long for Discord");
    }
    body += token;
    marks = nextMarks;
    fence = nextFence;
    lineStart = token.endsWith("\n") || (lineStart && token === " ");
    if (fence === null && /\s/.test(token)) {
      const boundary = {
        index: i,
        length: body.length,
        marks: [...marks],
        fence,
        lineStart,
      };
      if (token === "\n") {
        lineBreak = boundary;
        if (tokens[i - 1] === "\n") paragraphBreak = boundary;
      } else spaceBreak = boundary;
    }
  }
  if (body) chunks.push(prefix + body + close());
  return chunks;
}

function availableLanguages(doc) {
  return doc.languageOrder.filter(
    (id) => doc.variants[id].content.trim() || doc.variants[id].files.length,
  );
}
module.exports = {
  LANGUAGES,
  IDS,
  ID,
  fail,
  validateDocument,
  splitContent,
  availableLanguages,
};
