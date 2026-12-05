import { Editor, Mark, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { mentionLabel, mentionStart } from "../../shared/discord-mentions.mjs";
import { normalizeDiscordLinks } from "../../shared/discord-formatting.mjs";

function discordMark(name, delimiter, tag) {
  return Mark.create({
    name,
    parseHTML: () => [{ tag }],
    renderHTML: () => [tag, 0],
    parseMarkdown: (token, helpers) =>
      helpers.applyMark(name, helpers.parseInline(token.tokens || [])),
    renderMarkdown: (node, helpers) =>
      `${delimiter}${helpers.renderChildren(node)}${delimiter}`,
    markdownTokenizer: {
      name,
      level: "inline",
      start: (src) => src.indexOf(delimiter),
      tokenize(src, _tokens, lexer) {
        if (!src.startsWith(delimiter)) return;
        const end = src.indexOf(delimiter, delimiter.length);
        if (end <= delimiter.length) return;
        const text = src.slice(delimiter.length, end);
        return {
          type: name,
          raw: src.slice(0, end + delimiter.length),
          tokens: lexer.inlineTokens(text),
        };
      },
    },
  });
}
const DiscordToken = Node.create({
  name: "discordToken",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ raw: { default: "" } }),
  addOptions: () => ({ catalog: () => ({}) }),
  parseHTML: () => [
    {
      tag: "span[data-discord-token]",
      getAttrs: (el) => ({ raw: el.dataset.discordToken }),
    },
  ],
  renderHTML({ node }) {
    const match = /^<(a?):(\w+):(\d+)>$/.exec(node.attrs.raw);
    return [
      "span",
      {
        "data-discord-token": node.attrs.raw,
        class:
          "discord-token" +
          (mentionLabel(node.attrs.raw, this.options.catalog())
            ? " discord-mention"
            : ""),
      },
      ...(match
        ? [
            [
              "img",
              {
                src: `https://cdn.discordapp.com/emojis/${match[3]}.${match[1] ? "gif" : "png"}?size=32`,
                alt: `:${match[2]}:`,
                class: "inline-emoji",
              },
            ],
          ]
        : [
            mentionLabel(node.attrs.raw, this.options.catalog()) ||
              node.attrs.raw,
          ]),
    ];
  },
  parseMarkdown: (token) => ({
    type: "discordToken",
    attrs: { raw: token.raw },
  }),
  renderMarkdown: (node) => node.attrs.raw,
  markdownTokenizer: {
    name: "discordToken",
    level: "inline",
    start: mentionStart,
    tokenize(src, tokens) {
      const m =
        /^(?:<(?:a?:\w+:\d{17,20}|[@#][!&]?\d{17,20}|t:\d+:[tTdDfFR])>|@(?:everyone|here)\b)/.exec(
          src,
        );
      if (
        m?.[0].startsWith("@") &&
        tokens.length &&
        !/[\s(]$/.test(tokens.at(-1).raw)
      )
        return;
      if (m) return { type: "discordToken", raw: m[0] };
    },
  },
});
export function makeEditor(element, content, onUpdate, handlers = {}) {
  return new Editor({
    element,
    extensions: [
      StarterKit.configure({
        underline: false,
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false },
        trailingNode: false,
      }),
      discordMark("underline", "__", "u"),
      discordMark("spoiler", "||", "discord-spoiler"),
      DiscordToken.configure({ catalog: handlers.catalog || (() => ({})) }),
      Markdown,
    ],
    content,
    contentType: "markdown",
    editorProps: {
      handleKeyDown: (_view, event) => handlers.onKeyDown?.(event) || false,
      attributes: {
        "aria-label": "ข้อความภาษา / Language content",
        "data-placeholder": "เขียนข้อความสำหรับภาษานี้…",
      },
    },
    onUpdate: ({ editor }) => {
      onUpdate(normalizeDiscordLinks(editor.getMarkdown()));
      handlers.onCursor?.(editor);
    },
    onSelectionUpdate: ({ editor }) => handlers.onCursor?.(editor),
  });
}
