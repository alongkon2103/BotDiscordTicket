const crypto = require("node:crypto");
const { ChannelType, PermissionFlagsBits: P } = require("discord.js");
const {
  validateDocument,
  splitContent,
  availableLanguages,
  LANGUAGES,
  ID,
  fail,
} = require("./model");
const { ensureTestChannel, languageRow } = require("./discord");
const { createDropdownReader } = require("./reader");
const { filesFor: resolveFilesFor } = require("./attachments");
const { createMemberLookup, memberSummary } = require("./mentions");
const id = () => crypto.randomBytes(12).toString("hex");

function createService({ store, client, guildId, mediaDir }) {
  let jobs = Promise.resolve();
  function serial(fn) {
    const p = jobs.then(fn);
    jobs = p.catch(() => {});
    return p;
  }
  async function guild() {
    return client.guilds.fetch(guildId);
  }
  const mentions = createMemberLookup(guild);
  async function target(channelId) {
    const s = await store.read();
    const allowed = [
      s.settings.testChannelId,
      ...(s.settings.production ? s.settings.productionChannelIds : []),
    ];
    if (!allowed.includes(channelId))
      fail(
        "This channel is not enabled for publishing. Test mode permits only the private test channel.",
        403,
      );
    const g = await guild(),
      channel = await g.channels.fetch(channelId, { force: true });
    if (
      !channel ||
      channel.type !== ChannelType.GuildText ||
      channel.guildId !== guildId
    )
      fail("Invalid target channel");
    if (channelId === s.settings.testChannelId) {
      const overwrites = channel.permissionOverwrites.cache,
        everyone = overwrites.get(guildId);
      const trusted = new Set([
        "747088776303476776",
        "1509994500431417466",
        client.user.id,
      ]);
      if (
        !everyone?.deny.has(P.ViewChannel) ||
        [...overwrites.values()].some(
          (o) =>
            o.id !== guildId &&
            !trusted.has(o.id) &&
            o.allow.has(P.ViewChannel),
        )
      )
        fail(
          "Test channel privacy has changed. Restore Dev Team/Admin-only access before publishing.",
          403,
        );
    }
    if (
      !channel
        .permissionsFor(g.members.me)
        ?.has([
          P.ViewChannel,
          P.SendMessages,
          P.ReadMessageHistory,
          P.AttachFiles,
        ])
    )
      fail(
        "Bot needs View, Send, Read History and Attach Files in this channel",
        403,
      );
    return channel;
  }
  async function saveDocument(documentId, input) {
    const doc = validateDocument(input);
    return store.mutate((s) => {
      const existing = documentId && s.documents[documentId];
      if (documentId && !existing) fail("Document not found", 404);
      if (existing && input.revision !== existing.revision)
        fail("Document changed in another editor. Reload before saving.", 409);
      for (const v of Object.values(doc.variants))
        for (const file of v.files) if (!s.media[file]) fail("File not found");
      const key = documentId || id();
      s.documents[key] = {
        ...doc,
        id: key,
        revision: (existing?.revision || 0) + 1,
        updatedAt: Date.now(),
      };
      return s.documents[key];
    });
  }
  async function checkEmojis(doc) {
    const g = await guild(),
      emojis = await g.emojis.fetch();
    for (const v of Object.values(doc.variants)) {
      const refs = `${v.emoji}\n${v.content}`.matchAll(/<a?:\w+:(\d+)>/g);
      for (const match of refs)
        if (!emojis.has(match[1]))
          fail(
            "A custom emoji is no longer available in this server. Replace it before publishing.",
          );
    }
  }
  async function newOperation(
    documentId,
    channelId,
    publicationId,
    ping,
    expectedRevision,
    requestId,
  ) {
    if (requestId) {
      const state = await store.read(),
        reference = state.publishRequests?.[requestId];
      const existing = reference
        ? state.publications[reference]
        : Object.values(state.publications).find(
            (p) => p.requestId === requestId,
          );
      if (existing) {
        if (
          existing.documentId !== documentId ||
          existing.channelId !== channelId
        )
          fail("Publish request ID was reused for another target", 409);
        return existing.id;
      }
    }
    await target(channelId);
    const state = await store.read(),
      doc = state.documents[documentId];
    if (!doc) fail("Document not found", 404);
    if (expectedRevision !== undefined && doc.revision !== expectedRevision)
      fail(
        "Document changed after preview. Reload and review the new revision before publishing.",
        409,
      );
    const languages = availableLanguages(doc);
    if (!languages.includes(doc.defaultLanguage))
      fail("Write the default language before publishing");
    for (const lang of languages) splitContent(doc.variants[lang].content);
    await checkEmojis(doc);
    return store.mutate((s) => {
      const old = publicationId && s.publications[publicationId];
      if (
        publicationId &&
        (!old || old.documentId !== documentId || old.channelId !== channelId)
      )
        fail("Publication not found", 404);
      if (old?.operation)
        fail(
          "This publication has an unfinished operation. Retry it first.",
          409,
        );
      if (s.documents[documentId].revision !== doc.revision)
        fail("Document changed before publish. Preview again.", 409);
      const snapshotId = id(),
        pubId = publicationId || id();
      s.snapshots[snapshotId] = {
        id: snapshotId,
        documentId,
        document: doc,
        languages,
        createdAt: Date.now(),
      };
      s.publications[pubId] = {
        ...(old || {}),
        id: pubId,
        documentId,
        channelId,
        messageIds: old?.messageIds || [],
        snapshotId: old?.snapshotId || null,
        requestId: requestId || null,
        status: "publishing",
        updatedAt: Date.now(),
        operation: {
          id: id(),
          snapshotId,
          messageIds: [...(old?.messageIds || [])],
          index: 0,
          phase: "upsert",
          pending: null,
          ping: !!ping,
          initial: !old,
        },
      };
      if (requestId) {
        s.publishRequests ||= {};
        s.publishRequests[requestId] = pubId;
      }
      return pubId;
    });
  }
  function filesFor(variant, state) {
    return resolveFilesFor(variant, state, mediaDir);
  }
  async function recoverPending(channel, pending) {
    let before;
    for (let page = 0; page < 20; page++) {
      const messages = await channel.messages.fetch({
        limit: 100,
        ...(before ? { before } : {}),
      });
      const found = messages.find((m) => String(m.nonce) === pending.nonce);
      if (found) return found;
      if (
        messages.some(
          (m) =>
            m.author?.id === client.user.id &&
            m.createdTimestamp >= pending.at - 2000 &&
            m.nonce == null,
        )
      ) {
        fail(
          "Ambiguous Discord send: inspect this channel before retrying. No duplicate message was sent.",
          409,
        );
      }
      const oldest = messages.last();
      if (
        !oldest ||
        messages.size < 100 ||
        oldest.createdTimestamp < pending.at - 2000
      )
        return null;
      before = oldest.id;
    }
    fail(
      "Too much channel activity to safely recover this send. Inspect the channel before retrying.",
      409,
    );
  }
  async function cleanupInitial(publicationId, channel) {
    const p = (await store.read()).publications[publicationId];
    if (p.operation.phase !== "cleanup")
      await store.mutate((s) => {
        const op = s.publications[publicationId].operation;
        op.phase = "cleanup";
        op.cleanupIndex = op.messageIds.length - 1;
      });
    while (true) {
      const op = (await store.read()).publications[publicationId].operation,
        i = op.cleanupIndex;
      if (i < 0) break;
      if (op.messageIds[i])
        try {
          await (await channel.messages.fetch(op.messageIds[i])).delete();
        } catch (error) {
          if (error.code !== 10008) throw error;
        }
      await store.mutate((s) => {
        const o = s.publications[publicationId].operation;
        o.messageIds[i] = null;
        o.cleanupIndex--;
      });
    }
    await store.mutate((s) => {
      const op = s.publications[publicationId].operation;
      op.messageIds = [];
      op.index = 0;
      op.phase = "upsert";
      op.pending = null;
      op.id = id();
      delete op.cleanupIndex;
    });
  }
  async function run(publicationId) {
    let publication = (await store.read()).publications[publicationId];
    if (!publication?.operation) {
      if (publication?.status === "published") return publication;
      fail("No unfinished publication operation", 409);
    }
    const channel = await target(publication.channelId);
    try {
      if (publication.operation.phase === "cleanup")
        await cleanupInitial(publicationId, channel);
      while (true) {
        const state = await store.read(),
          p = state.publications[publicationId],
          op = p.operation;
        const snapshot = state.snapshots[op.snapshotId],
          variant =
            snapshot.document.variants[snapshot.document.defaultLanguage];
        const chunks = splitContent(variant.content),
          i = op.index;
        if (op.phase === "upsert" && i < chunks.length) {
          const payload = {
            content: chunks[i],
            embeds: [],
            flags: 4,
            allowedMentions: {
              parse: op.ping ? ["users", "roles", "everyone"] : [],
            },
            components:
              i === chunks.length - 1
                ? [languageRow(snapshot, `ml:p:${p.id}`)]
                : [],
            attachments: [],
            files: i === chunks.length - 1 ? filesFor(variant, state) : [],
          };
          let message;
          if (op.messageIds[i])
            message = await (
              await channel.messages.fetch(op.messageIds[i])
            ).edit(payload);
          else {
            let pending = op.pending;
            if (pending) message = await recoverPending(channel, pending);
            if (!message) {
              pending = pending || {
                nonce: crypto
                  .createHash("sha256")
                  .update(`${op.id}:${i}`)
                  .digest("hex")
                  .slice(0, 24),
                at: Date.now(),
              };
              await store.mutate((s) => {
                s.publications[publicationId].operation.pending = pending;
              });
              try {
                message = await channel.send({
                  ...payload,
                  nonce: pending.nonce,
                  enforceNonce: true,
                });
              } catch (error) {
                if (
                  (error.status >= 400 &&
                    error.status < 500 &&
                    error.status !== 429) ||
                  error.code === "ENOENT"
                )
                  await store.mutate((s) => {
                    s.publications[publicationId].operation.pending = null;
                  });
                throw error;
              }
            }
          }
          await store.mutate((s) => {
            const o = s.publications[publicationId].operation;
            o.messageIds[i] = message.id;
            o.index++;
            o.pending = null;
          });
        } else if (op.phase === "upsert") {
          await store.mutate((s) => {
            const o = s.publications[publicationId].operation;
            o.phase = "delete";
            o.index = chunks.length;
          });
        } else if (i < op.messageIds.length) {
          try {
            await (await channel.messages.fetch(op.messageIds[i])).delete();
          } catch (e) {
            if (e.code !== 10008) throw e;
          }
          await store.mutate((s) => {
            s.publications[publicationId].operation.index++;
          });
        } else {
          return store.mutate((s) => {
            const p = s.publications[publicationId];
            p.snapshotId = p.operation.snapshotId;
            p.messageIds = p.operation.messageIds.slice(0, chunks.length);
            p.operation = null;
            p.status = "published";
            p.error = null;
            p.updatedAt = Date.now();
            return p;
          });
        }
      }
    } catch (error) {
      error.publicationId = publicationId;
      // Remove confirmed partial messages of an initial publication. An
      // uncertain send stays pending so retries reconcile history first.
      publication = (await store.read()).publications[publicationId];
      if (
        publication.operation.initial &&
        !publication.operation.pending &&
        publication.operation.phase !== "cleanup"
      ) {
        try {
          await cleanupInitial(publicationId, channel);
        } catch (cleanup) {
          error.message += `; partial-message cleanup failed: ${cleanup.message}`;
        }
      }
      await store.mutate((s) => {
        const p = s.publications[publicationId];
        p.status = "repair-required";
        p.error = String(error.message).slice(0, 500);
      });
      throw error;
    }
  }
  const dropdownReader = createDropdownReader({
    store,
    client,
    guildId,
    mediaDir,
  });
  const handleInteraction = (interaction) => dropdownReader.handle(interaction);
  async function metadata() {
    const g = await guild(),
      channels = await g.channels.fetch(),
      emojis = await g.emojis.fetch(),
      roles = await g.roles.fetch(),
      s = await store.read();
    const referenced = [
      ...new Set(
        Object.values(s.documents).flatMap((document) =>
          Object.values(document.variants).flatMap((variant) =>
            [...variant.content.matchAll(/<@!?(\d{17,20})>/g)].map(
              (match) => match[1],
            ),
          ),
        ),
      ),
    ].slice(0, 20);
    const resolved = referenced.length
      ? await mentions({ ids: referenced.join(",") }).catch(() => ({
          members: [],
        }))
      : { members: [] };
    return {
      guild: { id: g.id, name: g.name },
      languages: LANGUAGES,
      settings: s.settings,
      roles: [...roles.values()]
        .filter((r) => r.id !== g.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({ id: r.id, name: r.name, mentionable: r.mentionable })),
      members: [
        ...new Map(
          [
            ...[...(g.members.cache?.values() || [])]
              .slice(0, 25)
              .map(memberSummary),
            ...resolved.members,
          ].map((member) => [member.id, member]),
        ).values(),
      ],
      canMentionEveryone: !!g.members.me?.permissions?.has(P.MentionEveryone),
      mentionChannels: [...channels.values()]
        .filter(
          (c) =>
            c &&
            c.type !== ChannelType.GuildCategory &&
            c.permissionsFor(g.members.me)?.has(P.ViewChannel),
        )
        .map((c) => ({ id: c.id, name: c.name, type: c.type })),
      channels: [...channels.values()]
        .filter(
          (c) =>
            c?.type === ChannelType.GuildText &&
            c.permissionsFor(g.members.me)?.has(P.ViewChannel),
        )
        .map((c) => ({ id: c.id, name: c.name })),
      emojis: [...emojis.values()].map((e) => ({
        id: e.id,
        name: e.name,
        animated: e.animated,
        url: e.imageURL({ size: 32 }),
        text: `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`,
      })),
    };
  }
  return {
    store,
    saveDocument,
    handleInteraction,
    metadata,
    mentions,
    bootstrap: async () => ensureTestChannel(await guild(), client, store),
    publish: (
      documentId,
      channelId,
      publicationId,
      ping = false,
      expectedRevision,
      requestId,
    ) =>
      serial(async () => {
        const key = await newOperation(
          documentId,
          channelId,
          publicationId,
          ping,
          expectedRevision,
          requestId,
        );
        const p = (await store.read()).publications[key];
        if (requestId && p.requestId !== requestId) return p;
        return run(key);
      }),
    retry: (publicationId) => serial(() => run(publicationId)),
    reconcile: (publicationId, input) =>
      serial(async () => {
        const s = await store.read(),
          p = s.publications[publicationId],
          op = p?.operation;
        if (!op?.pending)
          fail("This operation has no ambiguous send to reconcile", 409);
        if (
          input.operationId !== op.id ||
          input.index !== op.index ||
          input.nonce !== op.pending.nonce
        )
          fail(
            "The pending operation changed. Refresh and inspect the current message before reconciling.",
            409,
          );
        const channel = await target(p.channelId);
        if (input.action === "adopt") {
          if (!/^\d{17,20}$/.test(input.messageId || ""))
            fail("Enter the verified Discord message ID");
          const message = await channel.messages.fetch(input.messageId),
            snapshot = s.snapshots[op.snapshotId];
          const chunks = splitContent(
            snapshot.document.variants[snapshot.document.defaultLanguage]
              .content,
          );
          if (
            Object.values(s.publications).some(
              (q) =>
                q.messageIds.includes(message.id) ||
                q.operation?.messageIds.includes(message.id),
            )
          )
            fail(
              "This message is already assigned to a publication chunk",
              409,
            );
          if (
            message.author.id !== client.user.id ||
            message.content !== chunks[op.index] ||
            message.createdTimestamp < op.pending.at - 2000
          )
            fail("This message does not match the pending publication");
          const expectedFiles =
            op.index === chunks.length - 1
              ? filesFor(
                  snapshot.document.variants[snapshot.document.defaultLanguage],
                  s,
                )
                  .map((f) => f.name)
                  .sort()
              : [];
          if (
            JSON.stringify(
              [...message.attachments.values()].map((a) => a.name).sort(),
            ) !== JSON.stringify(expectedFiles)
          )
            fail("Message attachments do not match the pending publication");
          if (
            op.index === chunks.length - 1 &&
            !message.components.some((r) =>
              r.components.some(
                (c) => (c.customId || c.custom_id) === `ml:p:${p.id}`,
              ),
            )
          )
            fail("Message language controls do not match this publication");
          await store.mutate((s) => {
            const o = s.publications[publicationId].operation;
            o.messageIds[o.index] = message.id;
            o.index++;
            o.pending = null;
          });
        } else if (
          input.action === "resend" &&
          input.confirmation === "CONFIRMED ABSENT"
        ) {
          await store.mutate((s) => {
            const o = s.publications[publicationId].operation;
            o.pending = null;
            o.id = id();
          });
        } else
          fail(
            "Verify the channel and choose adopt or CONFIRMED ABSENT before resending",
          );
        return run(publicationId);
      }),
    async deleteDocument(documentId) {
      return store.mutate((s) => {
        if (
          Object.values(s.publications).some((p) => p.documentId === documentId)
        )
          fail(
            "Published documents cannot be deleted. Keep their snapshots for readers.",
            409,
          );
        delete s.documents[documentId];
      });
    },
    async settings(input) {
      const doc = validateDocument({
        title: "Settings",
        ...input,
        variants: {},
      });
      if (input.production && input.confirmation !== "ENABLE PRODUCTION")
        fail("Type ENABLE PRODUCTION to enable live publishing");
      const ids = input.productionChannelIds || [];
      if (
        !Array.isArray(ids) ||
        ids.length > 50 ||
        ids.some((x) => !/^\d{17,20}$/.test(x))
      )
        fail("Invalid production channel allowlist");
      const g = await guild();
      for (const channelId of ids) {
        const c = await g.channels.fetch(channelId);
        if (c?.type !== ChannelType.GuildText)
          fail("Production targets must be text channels");
      }
      return store.mutate((s) => {
        Object.assign(s.settings, {
          defaultLanguage: doc.defaultLanguage,
          languageOrder: doc.languageOrder,
          production: !!input.production,
          productionChannelIds: ids,
        });
        return s.settings;
      });
    },
  };
}
module.exports = { createService };
