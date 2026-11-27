const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

const P = Object.fromEntries(["ViewChannel", "ReadMessageHistory", "SendMessagesInThreads", "AttachFiles", "EmbedLinks"].map((p, i) => [p, 1n << BigInt(i)]))
function fixture({ archived = false, locked = false, timedOut = false, denied = false, addFails = false } = {}) {
    const calls = []
    const parent = {
        id: "panel", guild: { roles: { everyone: { id: "everyone" } } },
        permissionOverwrites: {
            cache: new Map(),
            edit: async (id, permissions) => {
                calls.push(["permissions", id, permissions])
                parent.permissionOverwrites.cache.set(id, { allow: { has: () => true }, deny: { has: () => false } })
            },
        },
    }
    parent.permissionOverwrites.cache.map = (fn) => [...parent.permissionOverwrites.cache.values()].map(fn)
    const member = { id: "customer", isCommunicationDisabled: () => timedOut }
    const channel = {
        id: "thread", type: 12, parent, parentId: parent.id, archived, locked, invitable: false,
        guild: { members: { fetch: async () => member } },
        permissionsFor: () => ({ has: () => !denied }),
        edit: async (patch) => { calls.push(["edit", patch]); Object.assign(channel, patch); return channel },
        members: {
            add: async (id) => { calls.push(["add", id]); if (addFails) throw new Error("Missing Permissions") },
            fetch: async () => ({ id: "customer" }),
        },
    }
    const module = { exports: {} }
    const filename = path.join(__dirname, "../lib/ticket-access.js")
    if (fs.existsSync(filename)) vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
        module, require: () => ({ PermissionFlagsBits: P, ChannelType: { PrivateThread: 12 } }),
    })
    return { api: module.exports, calls, parent, channel, member }
}

test("parent permits thread chat without granting normal channel posting or thread management", async () => {
    const f = fixture()
    assert.equal(typeof f.api.ensureParentAccess, "function")
    await f.api.ensureParentAccess(f.parent)
    const patch = f.calls[0][2]
    assert.equal(patch.SendMessagesInThreads, true)
    assert.equal(patch.ReadMessageHistory, true)
    assert.equal(patch.AttachFiles, true)
    assert.equal(patch.EmbedLinks, true)
    assert.equal(patch.SendMessages, undefined)
    assert.equal(patch.ManageThreads, undefined)
    await f.api.ensureParentAccess(f.parent)
    assert.equal(f.calls.length, 1, "already-correct permissions need no write")
})

test("archived and locked open tickets reopen and restore the opener's membership", async () => {
    const f = fixture({ archived: true, locked: true })
    assert.equal(typeof f.api.ensureTicketAccess, "function")
    await f.api.ensureTicketAccess(f.channel, "customer")
    assert.equal(f.channel.archived, false)
    assert.equal(f.channel.locked, false)
    assert.equal(f.channel.invitable, false)
    assert.ok(f.calls.some(([action, id]) => action === "add" && id === "customer"))
})

test("a role-level deny fails access verification instead of announcing a usable ticket", async () => {
    const f = fixture({ denied: true })
    assert.equal(typeof f.api.ensureTicketAccess, "function")
    await assert.rejects(() => f.api.ensureTicketAccess(f.channel, "customer"), /permission/i)
})

test("timeouts are respected and not bypassed", async () => {
    const f = fixture({ timedOut: true })
    assert.equal(typeof f.api.ensureTicketAccess, "function")
    await assert.rejects(() => f.api.ensureTicketAccess(f.channel, "customer"), /timed out/i)
    assert.equal(f.calls.length, 0)
})

test("failed thread membership propagates as an error", async () => {
    const f = fixture({ addFails: true })
    assert.equal(typeof f.api.ensureTicketAccess, "function")
    await assert.rejects(() => f.api.ensureTicketAccess(f.channel, "customer"), /Missing Permissions/)
})

test("backfill repairs open tickets and never touches closed tickets", async () => {
    const f = fixture({ archived: true, locked: true })
    const fetched = []
    const guild = { channels: { fetch: async (id) => {
        fetched.push(id)
        return id === "panel" ? f.parent : f.channel
    } } }
    const summary = await f.api.repairOpenTickets(guild, {
        old: { id: "old", channelId: "thread", openerId: "customer", status: "open" },
        closed: { id: "closed", channelId: "closed-thread", openerId: "customer", status: "closed" },
    }, { repair: true })
    assert.equal(summary.checked, 1)
    assert.equal(summary.accessible, 1)
    assert.equal(summary.failed, 0)
    assert.ok(!fetched.includes("closed-thread"))
    assert.equal(f.channel.archived, false)
})

test("audit reports inaccessible tickets without modifying Discord", async () => {
    const f = fixture({ denied: true })
    const summary = await f.api.repairOpenTickets({ channels: { fetch: async () => f.channel } }, {
        old: { id: "old", channelId: "thread", openerId: "customer", status: "open" },
    })
    assert.equal(summary.failed, 1)
    assert.equal(summary.accessible, 0)
    assert.equal(f.calls.length, 0)
})

test("missing channels are reported separately and not recreated", async () => {
    const f = fixture()
    const summary = await f.api.repairOpenTickets({ channels: { fetch: async () => null } }, {
        old: { id: "old", channelId: "deleted", openerId: "customer", status: "open" },
    }, { repair: true })
    assert.equal(summary.missingChannel, 1)
    assert.equal(summary.failed, 0)
    assert.equal(f.calls.length, 0)
})
