import { Lexer, getDefaults } from "marked";
const ID = "\\d{17,20}";
const normalize = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/\s+/g, "");
export function mentionStart(text) {
  const angle = text.indexOf("<"),
    broadcast = /(?:^|[\s(])@(everyone|here)\b/.exec(text);
  const at = broadcast ? broadcast.index + broadcast[0].indexOf("@") : -1;
  return angle < 0 ? at : at < 0 ? angle : Math.min(angle, at);
}
export function maskMentionCode(text) {
  let result = "",
    ticks = 0;
  for (let i = 0; i < text.length;) {
    if (text[i] === "\\" && !ticks) {
      result += "  ";
      i += 2;
      continue;
    }
    if (text[i] === "`") {
      let n = 1;
      while (text[i + n] === "`") n++;
      if (!ticks) ticks = n;
      else if (ticks === n) ticks = 0;
      result += " ".repeat(n);
      i += n;
      continue;
    }
    result += ticks ? " " : text[i];
    i++;
  }
  return result;
}
export function mentionQuery(text, cursor = text.length) {
  const prefix = text.slice(0, cursor),
    masked = maskMentionCode(prefix);
  const match = /(?:^|[\s(])([@#])([^\n@#<>`]{0,80})$/.exec(masked);
  if (!match) return null;
  const length = match[1].length + match[2].length;
  if (prefix.slice(-length) !== match[1] + match[2]) return null;
  if (/^@(everyone|here)\s/.test(prefix.slice(-length))) return null;
  if (match[1] === "#" && /\s/.test(match[2])) return null;
  return { trigger: match[1], query: match[2], length };
}
export function mentionLabel(raw, catalog = {}) {
  let match = new RegExp(`^<@&(${ID})>$`).exec(raw);
  if (match)
    return (
      "@" +
      (catalog.roles?.find((x) => x.id === match[1])?.name || "ยศ " + match[1])
    );
  match = new RegExp(`^<@!?(${ID})>$`).exec(raw);
  if (match)
    return (
      "@" +
      (catalog.members?.find((x) => x.id === match[1])?.name ||
        "สมาชิก " + match[1])
    );
  match = new RegExp(`^<#(${ID})>$`).exec(raw);
  if (match)
    return (
      "#" +
      ((catalog.mentionChannels || catalog.channels)?.find(
        (x) => x.id === match[1],
      )?.name || "ห้อง " + match[1])
    );
  if (/^@(everyone|here)$/.test(raw)) return raw;
  return null;
}
export function mentionChoices(
  catalog,
  { trigger = "@", query = "", kind = "all", manual = false } = {},
) {
  const q = normalize(query),
    items = [];
  if (trigger !== "#") {
    items.push(
      {
        kind: "broadcast",
        name: "everyone",
        label: "@everyone",
        detail: "ทุกคนที่มองเห็นห้องนี้",
        token: "@everyone",
      },
      {
        kind: "broadcast",
        name: "here",
        label: "@here",
        detail: "สมาชิกที่ออนไลน์และมองเห็นห้องนี้",
        token: "@here",
      },
    );
    for (const role of catalog.roles || [])
      items.push({
        kind: "role",
        name: role.name,
        label: "@" + role.name,
        detail: "ยศ",
        token: `<@&${role.id}>`,
      });
    for (const member of catalog.members || [])
      items.push({
        kind: "user",
        name: member.name + " " + (member.username || ""),
        label: "@" + member.name,
        detail: "สมาชิก" + (member.username ? " · " + member.username : ""),
        token: `<@${member.id}>`,
      });
  }
  if (trigger === "#" || (manual && kind === "all") || kind === "channel")
    for (const channel of catalog.mentionChannels || catalog.channels || [])
      items.push({
        kind: "channel",
        name: channel.name,
        label: "#" + channel.name,
        detail: "ห้อง",
        token: `<#${channel.id}>`,
      });
  return items
    .filter(
      (x) =>
        (kind === "all" || x.kind === kind) &&
        normalize(x.name + " " + x.token).includes(q),
    )
    .slice(0, 40);
}
export function hasNotifyingMentions(text) {
  const pattern = new RegExp(
    `<@!?${ID}>|<@&${ID}>|(?:^|[^\\w])@(?:everyone|here)\\b`,
  );
  function visible(token) {
    if (["code", "codespan", "escape", "html", "image"].includes(token.type))
      return false;
    if (token.type === "link" && token.autolink) return false;
    if (token.tokens) return token.tokens.some(visible);
    if (token.items) return token.items.some(visible);
    if (token.type === "table")
      return [...token.header, ...token.rows.flat()].some((cell) =>
        cell.tokens.some(visible),
      );
    return token.type === "text" && pattern.test(token.text);
  }
  // Discord uses backticks for code; indentation and HTML-looking text are literal.
  return Lexer.lexInline(text, getDefaults()).some(visible);
}

export async function hydrateMentionMembers(
  text,
  { catalog, lookup, isCurrent, onUpdate },
) {
  const known = new Set((catalog.members || []).map((member) => member.id));
  const ids = [
    ...new Set(
      [...text.matchAll(/<@!?(\d{17,20})>/g)].map((match) => match[1]),
    ),
  ].filter((id) => !known.has(id));
  for (let offset = 0; offset < ids.length && isCurrent(); offset += 20) {
    const result = await lookup(ids.slice(offset, offset + 20));
    if (!isCurrent()) return;
    catalog.members = [
      ...new Map(
        [...(catalog.members || []), ...result.members].map((member) => [
          member.id,
          member,
        ]),
      ).values(),
    ];
    onUpdate();
  }
}
