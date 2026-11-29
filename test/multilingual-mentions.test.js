const test = require("node:test"),
  assert = require("node:assert/strict");
const tools = import("../shared/discord-mentions.mjs").catch((error) => {
  if (error.code === "ERR_MODULE_NOT_FOUND") return {};
  throw error;
});
const role = "123456789012345678",
  user = "223456789012345678",
  channel = "323456789012345678";
const catalog = {
  roles: [{ id: role, name: "▸ Member" }],
  members: [{ id: user, name: "Alex", username: "alex" }],
  mentionChannels: [{ id: channel, name: "general" }],
};
test("real Discord IDs render as names and preserve the original mention token", async () => {
  const { mentionLabel } = await tools;
  assert.equal(typeof mentionLabel, "function");
  assert.equal(mentionLabel(`<@&${role}>`, catalog), "@▸ Member");
  assert.equal(mentionLabel(`<@!${user}>`, catalog), "@Alex");
  assert.equal(mentionLabel(`<#${channel}>`, catalog), "#general");
  assert.equal(mentionLabel("@everyone", catalog), "@everyone");
});
test("mention queries support role names with spaces and ignore code, escaped triggers and email", async () => {
  const { mentionQuery } = await tools;
  assert.equal(typeof mentionQuery, "function");
  assert.deepEqual(mentionQuery("Join @Dev Team"), {
    trigger: "@",
    query: "Dev Team",
    length: 9,
  });
  assert.deepEqual(mentionQuery("See #general"), {
    trigger: "#",
    query: "general",
    length: 8,
  });
  for (const text of [
    "mail@example.com",
    "\\@Member",
    "`@Member",
    "```\n@Member",
    `<@&${role}>`,
  ])
    assert.equal(mentionQuery(text), null, text);
});
test("role and channel choices insert actual Discord syntax, including special broadcasts", async () => {
  const { mentionChoices } = await tools;
  assert.equal(typeof mentionChoices, "function");
  assert.equal(
    mentionChoices(catalog, { trigger: "@", query: "member" }).find(
      (x) => x.kind === "role",
    ).token,
    `<@&${role}>`,
  );
  assert.equal(
    mentionChoices(catalog, { trigger: "@", query: "alex" }).find(
      (x) => x.kind === "user",
    ).token,
    `<@${user}>`,
  );
  assert.equal(
    mentionChoices(catalog, { trigger: "#", query: "gen" })[0].token,
    `<#${channel}>`,
  );
  assert.equal(
    mentionChoices(catalog, { trigger: "@", query: "every" })[0].token,
    "@everyone",
  );
});
test("only real notifying mentions enable publication notifications", async () => {
  const { hasNotifyingMentions } = await tools;
  assert.equal(typeof hasNotifyingMentions, "function");
  for (const text of [`<@&${role}>`, `<@${user}>`, "@everyone", "@here"])
    assert.equal(hasNotifyingMentions(text), true, text);
  for (const text of [
    "@Member",
    `<#${channel}>`,
    "`@everyone`",
    "```\n@here\n```",
    "\\@everyone",
    "someone@here",
  ])
    assert.equal(hasNotifyingMentions(text), false, text);
});
test("broadcast mentions remain intact when Discord messages are split", () => {
  const { splitContent } = require("../lib/multilingual/model");
  const chunks = splitContent("a".repeat(1997) + "@everyone" + "b".repeat(30));
  assert.equal(
    chunks.join(""),
    "a".repeat(1997) + "@everyone" + "b".repeat(30),
  );
  // Token boundary without the artificial suffix used above.
  const actual = splitContent("a".repeat(1997) + "@everyone " + "b".repeat(30));
  assert.ok(actual.some((chunk) => chunk.includes("@everyone")));
});

test("a resolved member can be selected by their numeric ID", async () => {
  const { mentionChoices } = await tools;
  assert.equal(
    mentionChoices(catalog, { query: user })[0]?.token,
    `<@${user}>`,
  );
});

test("notification defaults follow visible Markdown, including unmatched backticks", async () => {
  const { hasNotifyingMentions } = await tools;
  assert.equal(
    hasNotifyingMentions("[contact](https://example.test/@everyone)"),
    false,
  );
  assert.equal(hasNotifyingMentions("https://example.test/@everyone"), false);
  assert.equal(hasNotifyingMentions("`literal then @everyone"), true);
  assert.equal(hasNotifyingMentions("[tag @here](https://example.test)"), true);
});

test("active document member names hydrate in bounded batches and ignore stale responses", async () => {
  const { hydrateMentionMembers } = await tools;
  assert.equal(typeof hydrateMentionMembers, "function");
  const ids = Array.from({ length: 41 }, (_, n) =>
    String(323456789012345670n + BigInt(n)),
  );
  const names = { members: [] },
    calls = [];
  const lookup = async (batch) => {
    calls.push(batch);
    return { members: batch.map((id) => ({ id, name: "Resolved " + id })) };
  };
  await hydrateMentionMembers(ids.map((id) => `<@${id}>`).join(" "), {
    catalog: names,
    lookup,
    isCurrent: () => true,
    onUpdate: () => {},
  });
  assert.deepEqual(
    calls.map((batch) => batch.length),
    [20, 20, 1],
  );
  assert.equal(names.members.length, 41);
  const stale = { members: [] };
  await hydrateMentionMembers(`<@${user}>`, {
    catalog: stale,
    lookup,
    isCurrent: () => false,
    onUpdate: () => assert.fail("stale update"),
  });
  assert.deepEqual(stale.members, []);
});

test("Discord mentions after indentation or literal HTML are still notifying", async () => {
  const { hasNotifyingMentions } = await tools;
  assert.equal(hasNotifyingMentions(`    Notify <@${user}>`), true);
  assert.equal(hasNotifyingMentions(`<div>Notify <@${user}>`), true);
});
