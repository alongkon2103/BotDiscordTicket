import { Lexer, getDefaults } from "marked";

// Discord renders URL-labelled masked links literally; ordinary named links stay masked.
export function normalizeDiscordLinks(text) {
  if (!text.includes("](")) return text;
  function inline(source) {
    return Lexer.lexInline(source, getDefaults())
      .map((token) => {
        if (
          token.type === "link" &&
          token.raw.startsWith("[") &&
          token.text === token.href &&
          /^https?:\/\//i.test(token.href)
        )
          return "<" + token.href + ">";
        if (!token.tokens || token.type === "link") return token.raw;
        const inner = token.tokens.map((child) => child.raw).join(""),
          offset = token.raw.indexOf(inner);
        return inner && offset >= 0
          ? token.raw.slice(0, offset) +
              inline(inner) +
              token.raw.slice(offset + inner.length)
          : token.raw;
      })
      .join("");
  }
  const blocks = Lexer.lex(text, getDefaults());
  // Never let Markdown's newline normalization alter unrelated authored text.
  if (blocks.map((block) => block.raw).join("") !== text) return text;
  return blocks
    .map((block) => {
      let result = "",
        prose = "",
        fence = null;
      for (const line of block.raw.match(/[^\n]*\n|[^\n]+$/g) || []) {
        if (fence) {
          result += line;
          let tail = line;
          for (let depth = 0; depth < fence.quoteDepth; depth++)
            tail = tail.replace(/^ {0,3}> ?/, "");
          if (
            new RegExp("^[ \\t]*`{" + fence.length + ",}[ \\t]*\\n?$").test(
              tail,
            )
          )
            fence = null;
          continue;
        }
        const opening =
          /^((?:[ \t]*(?:> ?|[-+*] +|\d+[.)] +))*[ \t]*)(`{3,})([^`\n]*)\n?$/.exec(
            line,
          );
        if (opening) {
          result += inline(prose) + line;
          prose = "";
          fence = {
            length: opening[2].length,
            quoteDepth: (opening[1].match(/>/g) || []).length,
          };
        } else prose += line;
      }
      return result + inline(prose);
    })
    .join("");
}
