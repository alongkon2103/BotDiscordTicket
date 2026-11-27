require("dotenv").config({ quiet: true });
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs/promises");
const { REST, Routes, PermissionFlagsBits: P } = require("discord.js");
const { createStore } = require("../lib/multilingual/store");
const { createDropdownReader } = require("../lib/multilingual/reader");
async function main() {
  const rest = new REST().setToken(process.env.TOKEN),
    store = createStore(path.join(__dirname, "../data/multilingual.json"));
  const state = await store.read(),
    gid = process.env.GUILD_ID;
  assert.equal(state.settings.production, false);
  const channel = await rest.get(Routes.channel(state.settings.testChannelId)),
    roles = await rest.get(Routes.guildRoles(gid));
  const me = await rest.get(Routes.user("@me")),
    allowIds = new Set(["747088776303476776", "1509994500431417466", me.id]);
  const everyone = channel.permission_overwrites.find((o) => o.id === gid);
  assert.ok(BigInt(everyone.deny) & P.ViewChannel);
  for (const overwrite of channel.permission_overwrites)
    if (BigInt(overwrite.allow) & P.ViewChannel)
      assert.ok(allowIds.has(overwrite.id));
  function canView(roleIds) {
    let bits = BigInt(roles.find((r) => r.id === gid).permissions);
    for (const id of roleIds)
      bits |= BigInt(roles.find((r) => r.id === id)?.permissions || 0);
    if (bits & P.Administrator) return true;
    bits = (bits & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
    let allow = 0n,
      deny = 0n;
    for (const overwrite of channel.permission_overwrites)
      if (roleIds.includes(overwrite.id)) {
        allow |= BigInt(overwrite.allow);
        deny |= BigInt(overwrite.deny);
      }
    return !!(((bits & ~deny) | allow) & P.ViewChannel);
  }
  assert.equal(canView([]), false);
  assert.equal(canView(["747088776303476776"]), true);
  assert.equal(canView(["1509994500431417466"]), true);
  assert.equal(
    canView(
      roles
        .filter(
          (r) =>
            r.id !== gid &&
            !allowIds.has(r.id) &&
            !(BigInt(r.permissions) & P.Administrator),
        )
        .map((r) => r.id),
    ),
    false,
  );
  const publication = Object.values(state.publications).find(
    (p) =>
      p.documentId === "477f9ea218fd79d981276b09" && p.status === "published",
  );
  assert.ok(publication);
  const message = await rest.get(
    Routes.channelMessage(channel.id, publication.messageIds[0]),
  );
  const select = message.components[0].components[0],
    snapshot = state.snapshots[publication.snapshotId];
  assert.equal(message.embeds.length, 0);
  assert.equal(select.options.length, 6);
  assert.equal(select.options[0].emoji.name, "🇹🇭");
  assert.match(message.content, /<a?:\w+:\d+> Server emoji test/);
  assert.equal(message.attachments[0].description, "ประกาศภาษาไทย.png");
  assert.ok(/^file-[a-f0-9]{8}\.png$/.test(message.attachments[0].filename));
  const reader = createDropdownReader({
    store,
    guildId: gid,
    mediaDir: path.join(__dirname, "../data/multilingual-media"),
  });
  let payload,
    deferred = 0,
    updated = 0;
  function interaction(language) {
    return {
      customId: `ml:p:${publication.id}`,
      guildId: gid,
      user: { id: me.id },
      message: { channelId: channel.id, id: message.id },
      values: [language],
      deferReply: async (x) => {
        assert.equal(x.flags, 64);
        deferred++;
      },
      deferUpdate: async () => {
        updated++;
      },
      editReply: async (x) => {
        payload = x;
        return { id: "private-test" };
      },
      showModal: async () => assert.fail("Dropdown must not open a modal"),
    };
  }
  const imagePaths = new Set();
  for (const language of snapshot.languages) {
    await reader.handle(interaction(language));
    assert.deepEqual(payload.embeds, []);
    assert.ok(payload.content.length <= 2000);
    assert.equal(payload.files.length, 1);
    const mediaId = snapshot.document.variants[language].files[0];
    assert.equal(payload.files[0].description, state.media[mediaId].name);
    imagePaths.add(payload.files[0].attachment);
  }
  assert.equal(imagePaths.size, 6);
  assert.equal(deferred, 1);
  assert.equal(updated, 5);
  // Validate images + controls through Discord's API in the private test room.
  // A bot cannot impersonate a human dropdown click.
  const created = await rest.post(Routes.channelMessages(channel.id), {
    body: {
      content: payload.content,
      components: payload.components,
      flags: 4,
      allowed_mentions: { parse: [] },
      attachments: payload.files.map((f, i) => ({
        id: i,
        filename: f.name,
        description: f.description,
      })),
    },
    files: await Promise.all(
      payload.files.map(async (f) => ({
        name: f.name,
        data: await fs.readFile(f.attachment),
        contentType: "image/png",
      })),
    ),
  });
  try {
    assert.equal(created.embeds.length, 0);
    assert.equal(created.attachments.length, 1);
    assert.equal(created.components[0].components[0].options.length, 6);
  } finally {
    await rest.delete(Routes.channelMessage(channel.id, created.id));
  }
  console.log(
    JSON.stringify({
      discordVerification: "passed",
      testChannelId: channel.id,
      ordinaryMembersHidden: true,
      devTeamVisible: true,
      adminVisible: true,
      sixLanguageImages: true,
      serverEmoji: true,
      noEmbeds: true,
      onePrivateReaderReused: true,
      nativeImageControlsAcceptedByDiscord: true,
      temporaryMessageDeleted: true,
    }),
  );
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
