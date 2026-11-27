const { splitContent } = require("./model");
const { languageRow } = require("./discord");
const { filesFor } = require("./attachments");
const LIFE = 14 * 60_000;
function createDropdownReader({ store, guildId, mediaDir, now = Date.now }) {
  const sessions = new Map();
  function committed(publicationId, snapshotId, language, publicMessage) {
    return (
      store.select((s) => {
        const publication = s.publications[publicationId];
        if (
          publicMessage &&
          (!publication ||
            publication.channelId !== publicMessage.channelId ||
            !publication.messageIds.includes(publicMessage.id))
        )
          return { error: "This announcement is no longer available." };
        if (
          publicMessage &&
          (publication.operation || publication.status !== "published")
        )
          return {
            error:
              "This announcement is being updated. Please try again shortly.",
          };
        const snapshot =
          s.snapshots[publicMessage ? publication.snapshotId : snapshotId];
        if (!snapshot || !snapshot.languages.includes(language))
          return { error: "This language is unavailable." };
        const variant = snapshot.document.variants[language];
        const media = Object.fromEntries(
          variant.files.map((id) => [id, s.media[id]]),
        );
        return {
          snapshot: {
            id: snapshot.id,
            languages: snapshot.languages,
            document: {
              variants: Object.fromEntries(
                snapshot.languages.map((id) => [
                  id,
                  id === language
                    ? variant
                    : { emoji: snapshot.document.variants[id].emoji },
                ]),
              ),
            },
          },
          media,
        };
      }) || {
        error: "The language reader is starting up. Please try again shortly.",
      }
    );
  }
  function payload(data, publicationId, language, page, owner) {
    if (data.error)
      return {
        content: data.error,
        components: [],
        embeds: [],
        attachments: [],
        files: [],
        allowedMentions: { parse: [] },
      };
    const snapshot = data.snapshot,
      variant = snapshot.document.variants[language],
      chunks = splitContent(variant.content);
    page = Number.isSafeInteger(page)
      ? Math.max(0, Math.min(page, chunks.length - 1))
      : 0;
    const cid = (action, target = page) =>
      `ml:v:${publicationId}:${snapshot.id}:${language}:${target}:${owner}:${action}`;
    const buttons = [];
    if (chunks.length > 1)
      buttons.push(
        {
          type: 2,
          style: 2,
          label: "Previous",
          custom_id: cid("prev", Math.max(0, page - 1)),
          disabled: page === 0,
        },
        {
          type: 2,
          style: 2,
          label: `${page + 1}/${chunks.length}`,
          custom_id: cid("count"),
          disabled: true,
        },
        {
          type: 2,
          style: 2,
          label: "Next",
          custom_id: cid("next", Math.min(chunks.length - 1, page + 1)),
          disabled: page === chunks.length - 1,
        },
      );
    buttons.push({
      type: 2,
      style: 2,
      label: "ปิด / Close",
      custom_id: cid("close"),
    });
    return {
      content: chunks[page],
      embeds: [],
      flags: 4,
      allowedMentions: { parse: [] },
      attachments: [],
      files: page === 0 ? filesFor(variant, data, mediaDir) : [],
      components: [
        languageRow(snapshot, cid("lang", 0), language),
        { type: 1, components: buttons },
      ],
    };
  }
  function bind(record, interaction, message, followup = false) {
    record.messageId = message?.id || interaction.message?.id;
    record.expires = now() + LIFE;
    record.edit = followup
      ? (p) => interaction.webhook.editMessage(record.messageId, p)
      : (p) => interaction.editReply(p);
    record.delete = followup
      ? () => interaction.webhook.deleteMessage(record.messageId)
      : () => interaction.deleteReply();
  }
  async function handle(interaction) {
    if (
      interaction.guildId !== guildId ||
      !interaction.customId?.startsWith("ml:")
    )
      return false;
    const [, kind, ...parts] = interaction.customId.split(":");
    if (kind === "m") {
      await interaction.deferUpdate();
      return true;
    }
    for (const [key, s] of sessions)
      if (s.expires < now()) sessions.delete(key);
    let publicationId,
      snapshotId,
      language,
      page = 0,
      owner = interaction.user.id,
      action = "lang";
    if (kind === "p") {
      [publicationId] = parts;
      language = interaction.values?.[0];
    } else if (kind === "v") {
      [publicationId, snapshotId, language, page, owner, action] = parts;
      page = Number(page);
      if (interaction.values) {
        language = interaction.values[0];
        page = 0;
      }
    } else if (kind === "s" || kind === "r") {
      [snapshotId, language, page, owner] = parts;
      publicationId = "legacy";
      page = Number(page);
      if (kind === "s" && interaction.values) {
        language = interaction.values[0];
        page = 0;
      }
      if (kind === "r") page = 0;
    } else return false;
    if (owner !== interaction.user.id) {
      await interaction.reply({
        content: "These controls belong to another reader.",
        flags: 64,
      });
      return true;
    }
    const key = `${owner}:${publicationId}`,
      existing = sessions.get(key);
    const fresh = kind === "p" && !existing;
    const record = existing || {
      tail: Promise.resolve(),
      expires: now() + LIFE,
    };
    sessions.set(key, record);
    const acknowledgement = fresh
      ? interaction.deferReply({ flags: 64 })
      : interaction.deferUpdate();
    acknowledgement.catch(() => {});
    const previous = record.tail;
    const work = previous
      .catch(() => {})
      .then(async () => {
        await acknowledgement;
        if (kind !== "p") bind(record, interaction, interaction.message);
        if (action === "close") {
          await interaction.deleteReply();
          if (sessions.get(key) === record) sessions.delete(key);
          return;
        }
        const data = committed(
          publicationId,
          snapshotId,
          language,
          kind === "p" ? interaction.message : null,
        );
        const reply = payload(data, publicationId, language, page, owner);
        if (record.edit) {
          try {
            await record.edit(reply);
            return;
          } catch (error) {
            if (
              ![10008, 10015, 10062, 50027].includes(error.code) &&
              error.status !== 404
            )
              throw error;
          }
          const message = await interaction.followUp({ ...reply, flags: 68 });
          bind(record, interaction, message, true);
        } else if (fresh || kind !== "p") {
          const message = await interaction.editReply(reply);
          bind(record, interaction, message);
        } else {
          const message = await interaction.followUp({ ...reply, flags: 68 });
          bind(record, interaction, message, true);
        }
      });
    record.tail = work;
    try {
      await work;
    } catch (error) {
      if (!record.edit && sessions.get(key) === record && record.tail === work)
        sessions.delete(key);
      throw error;
    }
    return true;
  }
  return { handle };
}
module.exports = { createDropdownReader };
