const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

// Isolate Discord, persistence and notifications so tests never touch live tickets.
function fixture({ existingCount = 5, productError = false, emptyProducts = false, accessError = false } = {}) {
    const tickets = Object.fromEntries(Array.from({ length: existingCount }, (_, i) => [
        `ticket-${i + 1}`,
        { id: `ticket-${i + 1}`, openerId: "customer", type: "problem", status: "open", channelId: `old-${i}` },
    ]))
    const calls = { modals: [], replies: [], edits: [], threads: [], members: [], messages: [], access: [], deleted: [] }
    let counter = existingCount
    const product = { id: "game", nameEn: "Game", nameTh: null, price: 10 }
    const store = {
        findOpenByUserAndType: async (userId, type) => Object.values(tickets).find(
            (t) => t.openerId === userId && t.type === type && t.status === "open",
        ),
        nextTicketNumber: async () => ++counter,
        load: async () => ({ panel: { channelId: "panel" }, tickets }),
        addTicket: async (ticket) => { tickets[ticket.id] = ticket },
    }
    const panel = {
        isTextBased: () => true,
        threads: { create: async (options) => {
            calls.threads.push(options)
            return {
                id: `thread-${calls.threads.length}`, guildId: "guild",
                members: { add: async (id) => { calls.members.push(id) } },
                delete: async () => { calls.deleted.push(options.name) },
                send: async (message) => { calls.messages.push(message); return { pin: async () => {} } },
            }
        } },
    }
    const dependencies = {
        "discord.js": { ChannelType: { PrivateThread: 12 }, MessageFlags: { Ephemeral: 64 } },
        "./store": store,
        "./products": {
            listProducts: async () => {
                if (productError) throw new Error("database unavailable")
                return emptyProducts ? [] : [product]
            },
            productById: () => product,
        },
        "./transcript": {},
        "./ui": {
            LABEL: { purchase: "Purchase", problem: "Problem" }, SPECIAL_BY_ID: {},
            buildTicketModal: (type, products) => ({ type, products }),
            ticketEmbed: (ticket) => ({ title: ticket.id }),
            closeButton: (id) => ({ id }),
        },
        "./line": { notify: async () => {} },
        "./config": { loadStaffRoleIds: () => [] },
        "./ticket-access": {
            ensureParentAccess: async () => {},
            ensureTicketAccess: async (channel, userId) => {
                calls.access.push({ channelId: channel.id, userId })
                if (accessError) throw new Error("Customer cannot send messages")
                await channel.members.add(userId)
            },
        },
    }
    const module = { exports: {} }
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../lib/ticketing.js"), "utf8"), {
        module,
        require: (id) => {
            assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`)
            return dependencies[id]
        },
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => ({ unref() {} }),
    })
    const interaction = () => ({
        user: { id: "customer", tag: "customer#0001" },
        fields: { getStringSelectValues: () => ["game"], getTextInputValue: () => "Need help" },
        guild: { channels: { fetch: async () => panel }, roles: { cache: new Map() } },
        reply: async (message) => { calls.replies.push(message) },
        showModal: async (modal) => { calls.modals.push(modal) },
        deferReply: async () => {},
        editReply: async (message) => { calls.edits.push(message) },
    })
    return { handlers: module.exports, calls, tickets, interaction }
}

for (const type of ["purchase", "problem"]) {
    test(`${type}: opens the form despite existing tickets of the same type`, async () => {
        const f = fixture()
        Object.values(f.tickets).forEach((t) => { t.type = type })
        await f.handlers.handleOpenButton(f.interaction(), type)
        assert.equal(f.calls.modals.length, 1)
        assert.equal(f.calls.modals[0].type, type)
        assert.equal(f.calls.replies.length, 0)
    })

    test(`${type}: creates repeated tickets without closing existing tickets`, async () => {
        const f = fixture()
        Object.values(f.tickets).forEach((t) => { t.type = type })
        for (let i = 0; i < 3; i++) await f.handlers.handleModalSubmit(f.interaction(), type)
        assert.equal(f.calls.threads.length, 3)
        assert.equal(Object.keys(f.tickets).length, 8)
        assert.equal(new Set(Object.values(f.tickets).map((t) => t.id)).size, 8)
        assert.ok(Object.values(f.tickets).every((t) => t.status === "open"))
        assert.equal(f.calls.members.filter((id) => id === "customer").length, 3)
        assert.ok(f.calls.threads.every((t) => t.type === 12 && t.invitable === false))
        assert.equal(f.calls.messages.length, 3)
        assert.equal(f.calls.edits.filter((m) => m.content.startsWith("Ticket created at")).length, 3)
        assert.equal(f.calls.replies.length, 0)
    })
}

test("first ticket still creates successfully", async () => {
    const f = fixture({ existingCount: 0 })
    await f.handlers.handleModalSubmit(f.interaction(), "problem")
    assert.equal(f.tickets["ticket-001"].details, "Need help")
    assert.equal(f.calls.threads.length, 1)
})

test("new ticket verifies customer access before announcing success", async () => {
    const f = fixture({ existingCount: 0 })
    await f.handlers.handleModalSubmit(f.interaction(), "problem")
    assert.equal(f.calls.access.length, 1)
    assert.equal(f.calls.access[0].userId, "customer")
})

test("access failure removes the unusable new thread and does not save a ticket", async () => {
    const f = fixture({ existingCount: 0, accessError: true })
    await f.handlers.handleModalSubmit(f.interaction(), "problem")
    assert.equal(Object.keys(f.tickets).length, 0)
    assert.equal(f.calls.deleted.length, 1)
    assert.equal(f.calls.messages.length, 0)
    assert.match(f.calls.edits[0].content, /permission|access/i)
})

test("product fetch errors still return a private error instead of a form", async () => {
    const f = fixture({ existingCount: 0, productError: true })
    await f.handlers.handleOpenButton(f.interaction(), "problem")
    assert.equal(f.calls.modals.length, 0)
    assert.match(f.calls.replies[0].content, /Couldn't load the product list/)
    assert.equal(f.calls.replies[0].flags, 64)
})

test("empty product lists still return a private error", async () => {
    const f = fixture({ existingCount: 0, emptyProducts: true })
    await f.handlers.handleOpenButton(f.interaction(), "purchase")
    assert.equal(f.calls.modals.length, 0)
    assert.match(f.calls.replies[0].content, /No products available/)
    assert.equal(f.calls.replies[0].flags, 64)
})
