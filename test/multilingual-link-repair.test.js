const test = require("node:test"),
  assert = require("node:assert/strict");
const url = "https://aclassstore.com/products/ac-magnet",
  wrapped = `[${url}](${url})`;
test("existing-message repair is backed up, silent, preserves files/components and is idempotent", async () => {
  const { repairPublishedLinks } = require("../scripts/repair-discord-links");
  const state = {
    publications: {
      one: {
        id: "one",
        status: "published",
        channelId: "channel",
        messageIds: ["message", "missing", "plain"],
      },
    },
  };
  const original = {
    id: "message",
    author: { id: "bot" },
    content: "**ORDER NOW!**\n" + wrapped + "\n@everyone",
    attachments: [{ id: "file", filename: "cover.png" }],
    components: [{ type: 1, components: [{ custom_id: "ml:p:one" }] }],
    flags: 4,
  };
  const message = structuredClone(original),
    events = [];
  const rest = {
    get: async (route) => {
      if (route.endsWith("/missing"))
        throw Object.assign(new Error("deleted"), { code: 10008 });
      return route.endsWith("/plain")
        ? { ...original, id: "plain", content: url }
        : structuredClone(message);
    },
    patch: async (route, { body }) => {
      events.push(["patch", body]);
      assert.deepEqual(Object.keys(body).sort(), [
        "allowed_mentions",
        "content",
      ]);
      Object.assign(message, { content: body.content });
      return structuredClone(message);
    },
  };
  const options = {
    state,
    rest,
    botId: "bot",
    backup: async (entry) => events.push(["backup", entry]),
  };
  const plan = await repairPublishedLinks(options);
  assert.equal(plan.filter((x) => x.status === "would-fix").length, 1);
  assert.equal(events.length, 0);
  const done = await repairPublishedLinks({ ...options, apply: true });
  assert.equal(done.filter((x) => x.status === "fixed").length, 1);
  assert.deepEqual(
    events.map((x) => x[0]),
    ["backup", "patch"],
  );
  assert.deepEqual(events[1][1].allowed_mentions, {
    parse: [],
    replied_user: false,
  });
  assert.equal(message.content, "**ORDER NOW!**\n<" + url + ">\n@everyone");
  assert.deepEqual(message.attachments, original.attachments);
  assert.deepEqual(message.components, original.components);
  assert.deepEqual(events[0][1].before, original);
  await repairPublishedLinks({ ...options, apply: true });
  assert.equal(events.length, 2);
});
test("repair refuses another author, concurrent edits and unbacked changes", async () => {
  const { repairPublishedLinks } = require("../scripts/repair-discord-links");
  const state = {
    publications: {
      one: {
        id: "one",
        status: "published",
        channelId: "channel",
        messageIds: ["message"],
      },
    },
  };
  const message = {
    id: "message",
    author: { id: "bot" },
    content: wrapped,
    attachments: [],
    components: [],
  };
  for (const mode of ["foreign", "race", "backup"]) {
    let reads = 0,
      patches = 0;
    const rest = {
      get: async () => ({
        ...message,
        author: { id: mode === "foreign" ? "other" : "bot" },
        content: mode === "race" && ++reads > 1 ? "concurrent edit" : wrapped,
      }),
      patch: async () => {
        patches++;
      },
    };
    await assert.rejects(
      repairPublishedLinks({
        state,
        rest,
        botId: "bot",
        apply: true,
        backup: async () => {
          if (mode === "backup") throw new Error("backup failed");
        },
      }),
      /author|changed|backup/,
    );
    assert.equal(patches, 0);
  }
});
