const { ChannelType, PermissionFlagsBits: P } = require("discord.js");
const { LANGUAGES, fail } = require("./model");
const DEV_ROLE = "747088776303476776",
  ADMIN_ROLE = "1509994500431417466";
async function ensureTestChannel(guild, client, store) {
  const state = await store.read();
  await guild.roles.fetch();
  for (const id of [DEV_ROLE, ADMIN_ROLE])
    if (!guild.roles.cache.has(id)) fail(`Test role ${id} is missing`);
  let channel;
  if (state.settings.testChannelId)
    channel = await guild.channels.fetch(state.settings.testChannelId);
  if (!channel) {
    const channels = await guild.channels.fetch();
    channel = channels.find((c) => c?.topic === "multilingual-console-test:v1");
  }
  const permissionOverwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    ...[DEV_ROLE, ADMIN_ROLE, client.user.id].map((id) => ({
      id,
      allow: [
        P.ViewChannel,
        P.SendMessages,
        P.ReadMessageHistory,
        P.AttachFiles,
        P.EmbedLinks,
      ],
    })),
  ];
  if (!channel)
    channel = await guild.channels.create({
      name: "multilingual-test",
      type: ChannelType.GuildText,
      topic: "multilingual-console-test:v1",
      permissionOverwrites,
      reason: "Private Dev Team/Admin multilingual bot testing",
    });
  else
    await channel.permissionOverwrites.set(
      permissionOverwrites,
      "Keep multilingual tests private",
    );
  await store.mutate((s) => {
    s.settings.testChannelId = channel.id;
  });
  return channel;
}
function languageRow(snapshot, customId, selected) {
  const options = snapshot.languages.map((id) => {
    const language = LANGUAGES.find((l) => l.id === id),
      emoji = snapshot.document.variants[id].emoji;
    const option = {
      label: `${language.name} · ${language.code}`,
      value: id,
      default: id === selected,
    };
    if (emoji) {
      const custom = /^<(a?):(\w+):(\d+)>$/.exec(emoji);
      option.emoji = custom
        ? { id: custom[3], name: custom[2], animated: !!custom[1] }
        : { name: emoji };
    }
    return option;
  });
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: customId,
        placeholder: "เลือกภาษา / Choose your language",
        min_values: 1,
        max_values: 1,
        options,
      },
    ],
  };
}
module.exports = { ensureTestChannel, languageRow };
