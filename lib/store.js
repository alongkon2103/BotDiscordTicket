// Atomic JSON store for the ticket bot.
//
// Single source of truth for: the next ticket counter, the deployed panel
// pointer, the bootstrapped Discord category + log channel, and the ticket
// records themselves. We use atomic write (write to a sibling temp file +
// rename) so a crash mid-write can't leave a half-written JSON behind.

const fs = require("fs/promises")
const path = require("path")

const DATA_DIR = path.join(__dirname, "..", "data")
const FILE = path.join(DATA_DIR, "tickets.json")
const TMP = FILE + ".tmp"

const DEFAULT_STATE = {
    counter: 0,
    bootstrap: { categoryId: null, logChannelId: null },
    panel: { channelId: null, messageId: null },
    tickets: {},
}

let cache = null
// Serialise writes so two awaited save() calls don't interleave writes to
// the temp file. JSON is tiny — a single mutex is fine.
let writeQueue = Promise.resolve()

async function ensureDir() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    await fs.mkdir(path.join(DATA_DIR, "transcripts"), { recursive: true })
}

async function load() {
    if (cache) return cache
    await ensureDir()
    try {
        const raw = await fs.readFile(FILE, "utf8")
        const parsed = JSON.parse(raw)
        cache = { ...DEFAULT_STATE, ...parsed }
        cache.bootstrap = { ...DEFAULT_STATE.bootstrap, ...(parsed.bootstrap || {}) }
        cache.panel = { ...DEFAULT_STATE.panel, ...(parsed.panel || {}) }
        cache.tickets = parsed.tickets || {}
    } catch (err) {
        if (err.code !== "ENOENT") throw err
        cache = structuredClone(DEFAULT_STATE)
        await save()
    }
    return cache
}

async function save() {
    writeQueue = writeQueue.then(async () => {
        await ensureDir()
        const json = JSON.stringify(cache, null, 2)
        await fs.writeFile(TMP, json, "utf8")
        await fs.rename(TMP, FILE)
    })
    return writeQueue
}

// Get-by-channel is hot for the close button — keep a simple linear scan
// for now; a few hundred tickets is fine. If that grows, add a reverse map.
async function findByChannel(channelId) {
    const state = await load()
    return Object.values(state.tickets).find((t) => t.channelId === channelId)
}

async function countOpenByUserAndType(userId, type) {
    const state = await load()
    return Object.values(state.tickets).filter(
        (t) => t.openerId === userId && t.type === type && t.status === "open",
    ).length
}

async function findOpenByUserAndType(userId, type) {
    const state = await load()
    return Object.values(state.tickets).find(
        (t) => t.openerId === userId && t.type === type && t.status === "open",
    )
}

async function nextTicketNumber() {
    const state = await load()
    state.counter += 1
    await save()
    return state.counter
}

async function addTicket(ticket) {
    const state = await load()
    state.tickets[ticket.id] = ticket
    await save()
}

async function updateTicket(id, patch) {
    const state = await load()
    if (!state.tickets[id]) return null
    state.tickets[id] = { ...state.tickets[id], ...patch }
    await save()
    return state.tickets[id]
}

async function setBootstrap(patch) {
    const state = await load()
    state.bootstrap = { ...state.bootstrap, ...patch }
    await save()
}

async function setPanel(panel) {
    const state = await load()
    state.panel = panel
    await save()
}

module.exports = {
    load,
    save,
    findByChannel,
    countOpenByUserAndType,
    findOpenByUserAndType,
    nextTicketNumber,
    addTicket,
    updateTicket,
    setBootstrap,
    setPanel,
}
