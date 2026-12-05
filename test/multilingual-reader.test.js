const test = require("node:test"),
  assert = require("node:assert/strict");
const { createDropdownReader } = require("../lib/multilingual/reader");
function fixture() {
  const snapshot = {
    id: "a".repeat(24),
    languages: ["th", "en"],
    document: {
      variants: {
        th: { content: "สวัสดี", emoji: "🇹🇭", files: ["b".repeat(24)] },
        en: { content: "Hello", emoji: "🇬🇧", files: ["c".repeat(24)] },
      },
    },
  };
  const pub = {
    id: "d".repeat(24),
    channelId: "channel",
    messageIds: ["message"],
    status: "published",
    snapshotId: snapshot.id,
  };
  const state = {
    snapshots: { [snapshot.id]: snapshot },
    publications: { [pub.id]: pub },
    media: {
      ["b".repeat(24)]: { name: "thai.png" },
      ["c".repeat(24)]: { name: "english.png" },
    },
  };
  let now = 0;
  const reader = createDropdownReader({
    store: { select: (fn) => structuredClone(fn(state)) },
    guildId: "guild",
    mediaDir: "/media",
    now: () => now,
  });
  const events = [];
  const interaction = (lang = "en") => ({
    customId: `ml:p:${pub.id}`,
    guildId: "guild",
    message: { id: "message", channelId: "channel" },
    values: [lang],
    user: { id: "user" },
    deferReply: async (x) => events.push(["deferReply", x]),
    deferUpdate: async () => events.push(["deferUpdate"]),
    editReply: async (x) => {
      events.push(["edit", x]);
      return { id: "private" };
    },
    deleteReply: async () => events.push(["delete"]),
    followUp: async (x) => {
      events.push(["followUp", x]);
      return { id: "new-private" };
    },
    webhook: {
      editMessage: async (id, x) => events.push(["webhookEdit", x]),
      deleteMessage: async () => events.push(["webhookDelete"]),
    },
  });
  return {
    reader,
    events,
    state,
    snapshot,
    pub,
    interaction,
    advance: (ms) => {
      now += ms;
    },
  };
}
test("dropdown creates one private reader, then main dropdown edits the same reader with language-specific images", async () => {
  const f = fixture();
  await f.reader.handle(f.interaction("th"));
  await f.reader.handle(f.interaction("en"));
  assert.equal(f.events.filter((e) => e[0] === "deferReply").length, 1);
  const edits = f.events.filter((e) => ["edit", "webhookEdit"].includes(e[0]));
  assert.equal(edits.length, 2);
  assert.equal(edits[0][1].files[0].name, "thai.png");
  assert.equal(edits[1][1].files[0].name, "english.png");
  assert.equal(edits[1][1].content, "Hello");
  assert.deepEqual(edits[1][1].embeds, []);
  assert.ok(
    edits[1][1].components
      .flatMap((r) => r.components)
      .some((c) => c.custom_id.endsWith(":close")),
  );
});

test("legacy published translations show plain URL links without changing their committed snapshots", async () => {
  const f = fixture(),
    url = "https://aclassstore.com/products/ac-magnet";
  f.snapshot.document.variants.en.content = `**ORDER NOW!**\n[${url}](${url})`;
  const before = structuredClone(f.state);
  await f.reader.handle(f.interaction("en"));
  const payload = f.events.find((event) => event[0] === "edit")[1];
  assert.equal(payload.content, "**ORDER NOW!**\n<" + url + ">");
  assert.deepEqual(payload.allowedMentions.parse, []);
  assert.deepEqual(f.state, before);
});
test("private language changes edit in place, reject other readers and can close without changing the public post", async () => {
  const f = fixture();
  await f.reader.handle(f.interaction("en"));
  const payload = f.events.find((e) => e[0] === "edit")[1];
  const control = payload.components[0].components[0].custom_id;
  await f.reader.handle({ ...f.interaction("th"), customId: control });
  assert.equal(f.events.filter((e) => e[0] === "deferReply").length, 1);
  let error;
  await f.reader.handle({
    ...f.interaction(),
    customId: control,
    user: { id: "other" },
    reply: async (x) => {
      error = x;
    },
  });
  assert.equal(error.flags, 64);
  const close = payload.components
    .flatMap((r) => r.components)
    .find((c) => c.custom_id.endsWith(":close")).custom_id;
  await f.reader.handle({
    ...f.interaction(),
    customId: close,
    values: undefined,
  });
  assert.ok(f.events.some((e) => e[0] === "delete"));
});

test("private language switches replace video attachments without mentions or embeds", async () => {
  const f = fixture();
  f.state.media["b".repeat(24)] = { name: "thai.mp4", type: "video/mp4" };
  f.state.media["c".repeat(24)] = { name: "english.webm", type: "video/webm" };
  await f.reader.handle(f.interaction("th"));
  await f.reader.handle(f.interaction("en"));
  const edits = f.events.filter((event) =>
    ["edit", "webhookEdit"].includes(event[0]),
  );
  assert.deepEqual(
    edits.map((event) => event[1].files[0].name),
    ["thai.mp4", "english.webm"],
  );
  for (const [, payload] of edits) {
    assert.deepEqual(payload.attachments, []);
    assert.deepEqual(payload.embeds, []);
    assert.deepEqual(payload.allowedMentions.parse, []);
  }
});
test("expired reader opens a new private response; concurrent main selections do not pile up responses", async () => {
  const f = fixture();
  await Promise.all([
    f.reader.handle(f.interaction("en")),
    f.reader.handle(f.interaction("th")),
  ]);
  assert.equal(f.events.filter((e) => e[0] === "deferReply").length, 1);
  f.advance(16 * 60_000);
  await f.reader.handle(f.interaction("en"));
  assert.equal(f.events.filter((e) => e[0] === "deferReply").length, 2);
});
test("a failed first private reply never makes a queued public click edit the announcement", async () => {
  const f = fixture(),
    first = f.interaction("th"),
    second = f.interaction("en");
  first.editReply = async () => {
    throw new Error("private response failed");
  };
  second.editReply = async () =>
    assert.fail("Must never edit the public announcement");
  const results = await Promise.allSettled([
    f.reader.handle(first),
    f.reader.handle(second),
  ]);
  assert.equal(results[0].status, "rejected");
  assert.equal(results[1].status, "fulfilled");
  assert.equal(f.events.filter((e) => e[0] === "followUp").length, 1);
  assert.equal(f.events.find((e) => e[0] === "followUp")[1].flags & 64, 64);
});
