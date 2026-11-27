// First-run setup: make sure the Tickets category and tickets-log channel
// exist before any panel button can be pressed.
//
// Priority:
//   1. env override (TICKETS_CATEGORY_ID / LOG_CHANNEL_ID) — admin pinned it
//   2. id remembered in data/tickets.json — bot created it last time
//   3. fall through to fresh create + persist the new id
//
// Either way the resolved ids end up in tickets.json so a subsequent
// startup is idempotent.

const { ChannelType, PermissionFlagsBits } = require("discord.js")
const store = require("./store")
const { ensureParentAccess } = require("./ticket-access")

const CATEGORY_NAME = "Tickets"
const LOG_CHANNEL_NAME = "tickets-log"

async function bootstrap(guild, staffRoleIds) {
    const state = await store.load()
    let categoryId = process.env.TICKETS_CATEGORY_ID || state.bootstrap.categoryId

    categoryId = await ensureCategory(guild, categoryId)

    // tickets-log channel disabled for now — re-enable by uncommenting
    // here, in lib/ticketing.js handleCloseConfirm, and in .env.example.
    // let logChannelId = process.env.LOG_CHANNEL_ID || state.bootstrap.logChannelId
    // logChannelId = await ensureLogChannel(guild, logChannelId, categoryId, staffRoleIds)
    // await store.setBootstrap({ categoryId, logChannelId })
    // return { categoryId, logChannelId }

    await store.setBootstrap({ categoryId })
    if (state.panel.channelId) {
        const panel = await guild.channels.fetch(state.panel.channelId)
        if (panel?.type === ChannelType.GuildText) await ensureParentAccess(panel)
    }
    return { categoryId }
}

async function ensureCategory(guild, currentId) {
    if (currentId) {
        const ch = await guild.channels.fetch(currentId).catch(() => null)
        if (ch && ch.type === ChannelType.GuildCategory) return ch.id
        console.warn(`[bootstrap] stored category ${currentId} not found, recreating`)
    }
    const created = await guild.channels.create({
        name: CATEGORY_NAME,
        type: ChannelType.GuildCategory,
        reason: "Ticket bot bootstrap — category for ticket channels",
    })
    console.log(`[bootstrap] created Tickets category: ${created.id}`)
    return created.id
}

async function ensureLogChannel(guild, currentId, categoryId, staffRoleIds) {
    if (currentId) {
        const ch = await guild.channels.fetch(currentId).catch(() => null)
        if (ch && ch.type === ChannelType.GuildText) return ch.id
        console.warn(`[bootstrap] stored log channel ${currentId} not found, recreating`)
    }
    const overwrites = [
        {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel],
        },
        ...staffRoleIds.map((roleId) => ({
            id: roleId,
            // Read-only — transcripts are an audit trail, not a conversation.
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.ReadMessageHistory,
            ],
            deny: [PermissionFlagsBits.SendMessages],
        })),
    ]
    const created = await guild.channels.create({
        name: LOG_CHANNEL_NAME,
        type: ChannelType.GuildText,
        parent: categoryId,
        permissionOverwrites: overwrites,
        reason: "Ticket bot bootstrap — read-only transcript log",
    })
    console.log(`[bootstrap] created tickets-log channel: ${created.id}`)
    return created.id
}

module.exports = { bootstrap }
