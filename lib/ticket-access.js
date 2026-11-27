const { ChannelType, PermissionFlagsBits: P } = require("discord.js")

// Threads inherit these permissions from their parent. SendMessages is
// deliberately excluded: the panel can remain read-only for customers.
const THREAD_PERMISSIONS = {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessagesInThreads: true,
    AttachFiles: true,
    EmbedLinks: true,
}
const REQUIRED = Object.keys(THREAD_PERMISSIONS).map((name) => P[name])

async function ensureParentAccess(parent) {
    const everyoneId = parent.guild.roles.everyone.id
    const overwrite = parent.permissionOverwrites.cache.get(everyoneId)
    if (overwrite && REQUIRED.every((bit) => overwrite.allow.has(bit))) return
    await parent.permissionOverwrites.edit(everyoneId, THREAD_PERMISSIONS, {
        reason: "Allow ticket customers to read and send messages in private threads",
    })
}

function checkMemberPermissions(channel, member) {
    if (member.isCommunicationDisabled()) {
        const error = new Error("Ticket customer is timed out in this server.")
        error.code = "TICKET_MEMBER_TIMED_OUT"
        throw error
    }
    if (!channel.permissionsFor(member)?.has(REQUIRED)) {
        throw new Error("Ticket customer is missing permissions to read or send messages in this thread.")
    }
}

async function ensureTicketAccess(channel, userId) {
    if (channel.type !== ChannelType.PrivateThread) {
        throw new Error("Expected a private ticket thread; refusing to change another channel type.")
    }
    const member = await channel.guild.members.fetch({ user: userId, force: true })
    checkMemberPermissions(channel, member)
    if (channel.archived || channel.locked || channel.invitable) {
        await channel.edit({
            archived: false, locked: false, invitable: false,
            reason: "Restore access to an open support ticket",
        })
    }
    // PUT is idempotent and also restores users who accidentally left.
    await channel.members.add(userId)
    await channel.members.fetch({ member: userId, force: true })
    checkMemberPermissions(channel, member)
}

async function inspectTicketAccess(channel, userId) {
    const member = await channel.guild.members.fetch({ user: userId, force: true })
    checkMemberPermissions(channel, member)
    if (channel.type !== ChannelType.PrivateThread || channel.archived || channel.locked || channel.invitable) {
        throw new Error("Ticket must be an active, unlocked private thread with invitations disabled.")
    }
    await channel.members.fetch({ member: userId, force: true })
}

// Only records still marked open are eligible; closed conversations stay closed.
async function repairOpenTickets(guild, tickets, { repair = false, beforeChange = async () => {}, onResult = () => {} } = {}) {
    const summary = { checked: 0, accessible: 0, missingChannel: 0, missingMember: 0, timedOut: 0, failed: 0 }
    const parents = new Set()
    for (const ticket of Object.values(tickets).filter((t) => t.status === "open")) {
        summary.checked++
        try {
            const channel = await guild.channels.fetch(ticket.channelId, { force: true })
            if (!channel) { summary.missingChannel++; onResult(ticket, "missingChannel"); continue }
            if (channel.type !== ChannelType.PrivateThread) throw new Error("Stored ticket is not a private thread")
            if (repair) {
                const parent = await guild.channels.fetch(channel.parentId)
                if (!parents.has(parent.id)) {
                    await beforeChange({ kind: "parent", id: parent.id, overwrites: parent.permissionOverwrites.cache.map((o) => o.toJSON()) })
                    await ensureParentAccess(parent)
                    parents.add(parent.id)
                }
                await beforeChange({ kind: "thread", id: channel.id, archived: channel.archived, locked: channel.locked, invitable: channel.invitable })
                await ensureTicketAccess(channel, ticket.openerId)
            }
            await inspectTicketAccess(channel, ticket.openerId)
            summary.accessible++
            onResult(ticket, "accessible")
        } catch (error) {
            const status = error.code === 10003 ? "missingChannel"
                : error.code === 10007 ? "missingMember"
                : error.code === "TICKET_MEMBER_TIMED_OUT" ? "timedOut" : "failed"
            summary[status]++
            onResult(ticket, status, error)
        }
    }
    return summary
}

module.exports = { ensureParentAccess, ensureTicketAccess, inspectTicketAccess, repairOpenTickets }
