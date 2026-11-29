const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { createStore } = require("../lib/multilingual/store");
const { createService } = require("../lib/multilingual/service");
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ml-service-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createStore(path.join(dir, "state.json"));
  await store.mutate((s) => {
    s.settings.testChannelId = "channel";
  });
  const sent = [],
    messages = new Map();
  let failEdit = false,
    messageCounter = 0;
  const channel = {
    id: "channel",
    guildId: "guild",
    type: 0,
    permissionsFor: () => ({ has: () => true }),
    permissionOverwrites: {
      cache: new Map([
        [
          "guild",
          {
            id: "guild",
            deny: { has: () => true },
            allow: { has: () => false },
          },
        ],
      ]),
    },
    send: async (payload) => {
      const m = {
        id: String(++messageCounter),
        payload,
        edit: async (p) => {
          if (failEdit) throw new Error("network");
          m.payload = p;
          return m;
        },
        delete: async () => messages.delete(m.id),
      };
      sent.push(payload);
      messages.set(m.id, m);
      return m;
    },
    messages: {
      fetch: async (id) => {
        if (!messages.has(id))
          throw Object.assign(new Error("Unknown Message"), { code: 10008 });
        return messages.get(id);
      },
    },
  };
  const guild = {
    id: "guild",
    members: { me: {} },
    channels: { fetch: async () => channel },
    emojis: { fetch: async () => new Map() },
  };
  const client = { guilds: { fetch: async () => guild }, user: { id: "bot" } };
  const service = createService({
    store,
    client,
    guildId: "guild",
    mediaDir: dir,
  });
  return {
    service,
    store,
    sent,
    messages,
    channel,
    setFail: (v) => {
      failEdit = v;
    },
  };
}
const input = () => ({
  title: "Hello",
  defaultLanguage: "th",
  languageOrder: ["th", "en"],
  variants: { th: { content: "สวัสดี" }, en: { content: "Hello" } },
});

test("publication notifications honor the checkbox while private translations stay silent", async t => {
  const f = await fixture(t), content = '<@223456789012345678> <@&123456789012345678> @everyone';
  const doc = await f.service.saveDocument(null, {...input(), variants: {th: {content}, en: {content}}});
  const p = await f.service.publish(doc.id, 'channel', undefined, true);
  assert.deepEqual(f.sent[0].allowedMentions.parse, ['users','roles','everyone']);
  let privatePayload;
  await f.service.handleInteraction({customId:`ml:p:${p.id}`, guildId:'guild', message:{id:p.messageIds[0],channelId:'channel'}, values:['en'], user:{id:'reader'}, deferReply:async()=>{}, editReply: async payload => {privatePayload=payload; return {id:'private'};}});
  assert.deepEqual(privatePayload.allowedMentions.parse, []);
  await f.service.publish(doc.id, 'channel', undefined, false);
  assert.deepEqual(f.sent.at(-1).allowedMentions.parse, []);
});
test("public dropdown responds privately and isolates unpublished drafts",async t=>{
  const f=await fixture(t),doc=await f.service.saveDocument(null,input()),p=await f.service.publish(doc.id,"channel");
  let payload;const i={customId:`ml:p:${p.id}`,guildId:"guild",message:{id:p.messageIds[0],channelId:"channel"},values:["en"],user:{id:"reader"},deferReply:async x=>assert.equal(x.flags,64),deferUpdate:async()=>{},editReply:async x=>{payload=x;return{id:"private"}}};
  await f.service.handleInteraction(i);assert.equal(payload.content,"Hello");assert.deepEqual(payload.embeds,[]);
  await f.service.saveDocument(doc.id,{...input(),revision:doc.revision,variants:{th:{content:"DRAFT"},en:{content:"new draft"}}});
  await f.service.handleInteraction(i);assert.equal(payload.content,"Hello");assert.equal(f.sent.length,1);
});
test("channel scope enforced, stale draft edits rejected, failed update is resumable", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input());
  await assert.rejects(f.service.publish(doc.id, "public"), /channel/i);
  const p = await f.service.publish(doc.id, "channel");
  const next = await f.service.saveDocument(doc.id, {
    ...input(),
    revision: doc.revision,
    variants: { th: { content: "Changed" }, en: { content: "Updated" } },
  });
  await assert.rejects(
    f.service.saveDocument(doc.id, { ...input(), revision: doc.revision }),
    /changed/i,
  );
  f.setFail(true);
  await assert.rejects(f.service.publish(doc.id, "channel", p.id), /network/);
  assert.equal(
    (await f.store.read()).publications[p.id].status,
    "repair-required",
  );
  f.setFail(false);
  await f.service.retry(p.id);
  const saved = (await f.store.read()).publications[p.id];
  assert.equal(saved.status, "published");
  assert.equal(f.messages.get("1").payload.content, "Changed");
  assert.equal(f.sent.length, 1);
});
test("long private translations have unique page controls and no modal",async t=>{
  const f=await fixture(t),doc=await f.service.saveDocument(null,{...input(),variants:{th:{content:"สวัสดี"},en:{content:"word ".repeat(1700)}}}),p=await f.service.publish(doc.id,"channel");
  let payload;await f.service.handleInteraction({customId:`ml:p:${p.id}`,guildId:"guild",message:{id:p.messageIds[0],channelId:"channel"},values:["en"],user:{id:"reader"},deferReply:async()=>{},editReply:async x=>{payload=x;return{id:"private"}}});
  assert.ok(payload.content.length<=2000);const ids=payload.components.flatMap(r=>r.components.map(c=>c.custom_id));assert.equal(new Set(ids).size,ids.length);assert.ok(ids.some(x=>x.endsWith(":next")));
});
test("old modal submit controls still close without posting a message",async t=>{
  const f=await fixture(t);let acknowledged=false;await f.service.handleInteraction({customId:'ml:m:old:en:0:reader',guildId:'guild',user:{id:'reader'},deferUpdate:async()=>{acknowledged=true}});assert.equal(acknowledged,true);assert.equal(f.sent.length,0);
});
test("test channel privacy drift blocks publish even when the bot can send", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input());
  f.channel.permissionOverwrites.cache.get("guild").deny.has = () => false;
  await assert.rejects(f.service.publish(doc.id, "channel"), /privacy/i);
});
test("preview revision is enforced and duplicate request IDs do not duplicate a post", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input()),
    requestId = "1".repeat(24);
  await assert.rejects(
    f.service.publish(
      doc.id,
      "channel",
      null,
      false,
      doc.revision - 1,
      requestId,
    ),
    /changed after preview/i,
  );
  const p = await f.service.publish(
    doc.id,
    "channel",
    null,
    false,
    doc.revision,
    requestId,
  );
  const again = await f.service.publish(
    doc.id,
    "channel",
    null,
    false,
    doc.revision,
    requestId,
  );
  assert.equal(p.id, again.id);
  assert.equal(f.sent.length, 1);
  await f.service.publish(
    doc.id,
    "channel",
    p.id,
    false,
    doc.revision,
    "2".repeat(24),
  );
  await f.service.publish(
    doc.id,
    "channel",
    null,
    false,
    doc.revision,
    requestId,
  );
  assert.equal(f.sent.length, 1);
});
test("confirmed rejection cleans up initial partial messages and exposes operation ID", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, {
      ...input(),
      variants: { th: { content: "word ".repeat(800) } },
    });
  const send = f.channel.send;
  let count = 0;
  f.channel.send = async (payload) => {
    if (++count === 2)
      throw Object.assign(new Error("Invalid form"), { status: 400 });
    return send(payload);
  };
  let failed;
  try {
    await f.service.publish(doc.id, "channel");
  } catch (e) {
    failed = e;
  }
  assert.ok(failed.publicationId);
  assert.equal(f.messages.size, 0);
  const p = (await f.store.read()).publications[failed.publicationId];
  assert.equal(p.operation.pending, null);
  assert.equal(p.status, "repair-required");
  f.channel.send = send;
  await f.service.retry(p.id);
  assert.ok(f.messages.size > 1);
});
test("partial cleanup failure retains a chronological prefix and retry never reorders chunks", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, {
      ...input(),
      variants: { th: { content: "word ".repeat(1500) } },
    });
  const send = f.channel.send;
  let count = 0,
    failedId;
  f.channel.send = async (payload) => {
    if (++count === 3)
      throw Object.assign(new Error("Rejected"), { status: 400 });
    const m = await send(payload);
    if (count === 2)
      m.delete = async () => {
        throw new Error("cleanup unavailable");
      };
    return m;
  };
  try {
    await f.service.publish(doc.id, "channel");
  } catch (e) {
    failedId = e.publicationId;
    assert.match(e.message, /cleanup failed/);
  }
  assert.deepEqual([...f.messages.keys()], ["1", "2"]);
  f.messages.get("2").delete = async () => f.messages.delete("2");
  f.channel.send = send;
  const p = await f.service.retry(failedId);
  assert.deepEqual([...f.messages.keys()], p.messageIds);
});
test("stale reconciliation cannot act on a different pending operation", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input());
  f.channel.send = async () => {
    throw new Error("connection lost");
  };
  let publicationId;
  try {
    await f.service.publish(doc.id, "channel");
  } catch (e) {
    publicationId = e.publicationId;
  }
  const p = (await f.store.read()).publications[publicationId];
  await assert.rejects(
    f.service.reconcile(publicationId, {
      action: "resend",
      confirmation: "CONFIRMED ABSENT",
      operationId: "outdated",
      index: 0,
      nonce: p.operation.pending.nonce,
    }),
    /changed/i,
  );
  assert.equal(
    (await f.store.read()).publications[publicationId].operation.pending.nonce,
    p.operation.pending.nonce,
  );
});
test("replaying an old request does not resume a newer failed update", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input()),
    a = "a".repeat(24),
    b = "b".repeat(24);
  const p = await f.service.publish(
    doc.id,
    "channel",
    null,
    false,
    doc.revision,
    a,
  );
  f.setFail(true);
  await assert.rejects(
    f.service.publish(doc.id, "channel", p.id, false, doc.revision, b),
  );
  f.setFail(false);
  await f.service.publish(doc.id, "channel", null, false, doc.revision, a);
  assert.equal(
    (await f.store.read()).publications[p.id].status,
    "repair-required",
  );
});
test("persisted cleanup resumes before any new send after a restart", async (t) => {
  const f = await fixture(t),
    doc = await f.service.saveDocument(null, input()),
    p = await f.service.publish(doc.id, "channel");
  await (await f.channel.messages.fetch(p.messageIds[0])).delete();
  await f.store.mutate((s) => {
    const pub = s.publications[p.id];
    pub.status = "repair-required";
    pub.operation = {
      id: "cleanup-id",
      snapshotId: pub.snapshotId,
      messageIds: [null],
      index: 1,
      phase: "cleanup",
      cleanupIndex: -1,
      initial: true,
      pending: null,
    };
  });
  const result = await f.service.retry(p.id);
  assert.ok(result.messageIds.every(Boolean));
  assert.equal(result.status, "published");
});
