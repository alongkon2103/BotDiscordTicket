// Core ticket flow: open modal → create channel → close.
//
// This module owns Discord state changes for tickets — channel creation,
// permission overwrites, JSON updates, transcript orchestration. Interaction
// dispatch (which customId routes here) stays in index.js.

const { ChannelType, MessageFlags } = require("discord.js")
const store = require("./store")
const products = require("./products")
const transcript = require("./transcript")
const ui = require("./ui")
const line = require("./line")
const { loadStaffRoleIds } = require("./config")

// Plug-in point for future LINE / webhook notifications. Replace the
// console.log with whatever notification adapter we wire up later — the
// rest of the flow doesn't care.
async function onTicketCreated(ticket, channel) {
    const num = String(ticket.number).padStart(3, "0")
    console.log(
        `[notify] new ticket #${num} (${ticket.type}) — opener=${ticket.openerTag} ` +
            `product=${ticket.productName}`,
    )

    await line.notify(buildLineMessage(ticket, channel)).catch((err) =>
        console.error("[line] notify error:", err),
    )
}

// Compact LINE template — one line per field so the message can be
// glanced over without scrolling. Multi-line details and the Discord
// link go at the tail so they can grow without pushing other fields out
// of view.
function buildLineMessage(ticket, channel) {
    const num = String(ticket.number).padStart(3, "0")
    const product =
        ticket.productNameTh && ticket.productNameTh !== ticket.productName
            ? `${ticket.productName} / ${ticket.productNameTh}`
            : ticket.productName

    const openedAt =
        new Date(ticket.createdAt).toLocaleString("th-TH", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "Asia/Bangkok",
        }) + " น."

    const lines = [
        `${ticket.type.toUpperCase()} TICKET #${num}`,
        `Topic: ${product}`,
        `By: ${ticket.openerTag}`,
        `At: ${openedAt}`,
    ]
    const details = ticket.details?.trim()
    if (details) {
        // Single-line details stay inline; multi-line details break under
        // a bare "Details:" header so subsequent lines don't look like
        // they belong to a new field.
        if (details.includes("\n")) {
            lines.push("Details:", details)
        } else {
            lines.push(`Details: ${details}`)
        }
    }
    if (channel?.guildId && channel?.id) {
        lines.push(`Open: https://discord.com/channels/${channel.guildId}/${channel.id}`)
    }
    return lines.join("\n")
}

// ─── Button: panel "Open Purchase/Problem" ─────────────────────────
//
// One step: pop the modal directly with the product select baked in.
// We must answer Discord within 3 s with `showModal` — so this path
// can never use `deferReply`. Any error must reply with a plain
// ephemeral message instead.

async function handleOpenButton(interaction, type) {
    const existing = await store.findOpenByUserAndType(interaction.user.id, type)
    if (existing) {
        await interaction.reply({
            content:
                `You already have a ${ui.LABEL[type]} ticket open at <#${existing.channelId}>. ` +
                `Please close it before opening another.`,
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    let productList
    try {
        productList = await products.listProducts()
    } catch (err) {
        console.error("[open] products fetch failed:", err.message)
        await interaction.reply({
            content: "Couldn't load the product list. Please try again shortly.",
            flags: MessageFlags.Ephemeral,
        })
        return
    }
    if (!productList || productList.length === 0) {
        await interaction.reply({
            content: "No products available yet. An admin needs to add one first.",
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    await interaction.showModal(ui.buildTicketModal(type, productList))
}

// ─── Modal submit: create ticket channel ───────────────────────────

async function handleModalSubmit(interaction, type) {
    const [productId] = interaction.fields.getStringSelectValues("product")
    // Defence in depth — we check rate limit on Open, Pick, and again here
    // because each layer can be reached separately if the user races clicks.
    const existing = await store.findOpenByUserAndType(interaction.user.id, type)
    if (existing) {
        await interaction.reply({
            content: `You already have a ${ui.LABEL[type]} ticket open at <#${existing.channelId}>.`,
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    const details = interaction.fields.getTextInputValue("details")

    // Snapshot product info now — if it gets renamed/deleted later, the
    // ticket still shows what the user actually picked.
    const product = (await resolveProduct(productId)) || {
        id: productId,
        nameEn: "(unknown)",
        nameTh: null,
        price: null,
        imageUrl: null,
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral })

    const number = await store.nextTicketNumber()
    const ticketId = `ticket-${String(number).padStart(3, "0")}`

    const state = await store.load()
    const panelChannelId = state.panel.channelId
    if (!panelChannelId) {
        await interaction.editReply({
            content:
                "The ticket panel isn't deployed yet — ask an admin to run /setup-panel first.",
        })
        return
    }

    const staffRoleIds = loadStaffRoleIds()
    const guild = interaction.guild

    let panelChannel
    try {
        panelChannel = await guild.channels.fetch(panelChannelId)
    } catch (err) {
        console.error("[create] panel channel fetch failed:", err.message)
    }
    if (!panelChannel || !panelChannel.isTextBased()) {
        await interaction.editReply({
            content:
                "The panel channel is missing — ask an admin to re-run /setup-panel.",
        })
        return
    }

    // Private thread off the panel channel. `invitable: false` means
    // only the bot (and anyone with ManageThreads) can add new members,
    // so users can't drag friends into someone else's ticket.
    let channel
    try {
        channel = await panelChannel.threads.create({
            name: ticketId,
            type: ChannelType.PrivateThread,
            invitable: false,
            autoArchiveDuration: 4320,
            reason: `Ticket opened by ${interaction.user.tag}`,
        })
    } catch (err) {
        console.error("[create] thread create failed:", err.message)
        await interaction.editReply({
            content: "Couldn't create the ticket thread. Please contact an admin.",
        })
        return
    }

    // Add the opener, then every member of every staff role. Role
    // mentions alone don't auto-join users to private threads — we have
    // to add each individual member explicitly.
    await channel.members.add(interaction.user.id, "Ticket opener").catch((e) =>
        console.warn("[create] opener add failed:", e.message),
    )
    const staffMemberIds = collectStaffMemberIds(guild, staffRoleIds)
    if (staffMemberIds.size === 0 && staffRoleIds.length > 0) {
        // Member cache may not be warm yet — chunk-fetch then retry.
        await guild.members.fetch().catch(() => {})
        collectStaffMemberIds(guild, staffRoleIds).forEach((id) => staffMemberIds.add(id))
    }
    for (const memberId of staffMemberIds) {
        if (memberId === interaction.user.id) continue
        await channel.members.add(memberId, "Ticket staff").catch((e) =>
            console.warn(`[create] staff add ${memberId} failed:`, e.message),
        )
    }

    const ticket = {
        id: ticketId,
        number,
        type,
        channelId: channel.id,
        openerId: interaction.user.id,
        openerTag: interaction.user.tag,
        productId: product.id,
        productName: product.nameEn,
        productNameTh: product.nameTh,
        productPrice: product.price,
        productImageUrl: product.imageUrl,
        details,
        createdAt: Date.now(),
        status: "open",
    }
    await store.addTicket(ticket)

    // First message: ping staff + opener, drop embed + Close button, then pin
    const mentions = [
        ...staffRoleIds.map((r) => `<@&${r}>`),
        `<@${interaction.user.id}>`,
    ].join(" ")
    const firstMessage = await channel.send({
        content: `${mentions}\nA new ticket needs attention.`,
        embeds: [ui.ticketEmbed(ticket)],
        components: [ui.closeButton(ticket.id)],
        // Allow the role-mention to actually ping
        allowedMentions: { roles: staffRoleIds, users: [interaction.user.id] },
    })
    try {
        await firstMessage.pin()
    } catch (err) {
        console.warn("[create] couldn't pin first message:", err.message)
    }

    await interaction.editReply({
        content: `Ticket created at <#${channel.id}> — this notice disappears in 15s.`,
    })
    setTimeout(() => {
        interaction.deleteReply().catch(() => {})
    }, 15_000).unref()

    onTicketCreated(ticket, channel).catch((err) =>
        console.error("[notify] hook failed:", err),
    )
}

// ─── Button: Close (in ticket first message) ───────────────────────

async function handleCloseButton(interaction, ticketId) {
    const allowed = await isStaff(interaction)
    if (!allowed) {
        await interaction.reply({
            content: "Only staff can close tickets.",
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    const ticket = (await store.load()).tickets[ticketId]
    if (!ticket || ticket.status !== "open") {
        await interaction.reply({
            content: "Ticket not found or already closed.",
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    await interaction.reply({
        embeds: [ui.closeConfirmEmbed()],
        components: [ui.closeConfirmButtons(ticketId)],
        flags: MessageFlags.Ephemeral,
    })
}

async function handleCloseConfirm(interaction, ticketId) {
    const allowed = await isStaff(interaction)
    if (!allowed) {
        await interaction.update({
            content: "Permission lost mid-action.",
            embeds: [],
            components: [],
        })
        return
    }

    const state = await store.load()
    const ticket = state.tickets[ticketId]
    if (!ticket || ticket.status !== "open") {
        await interaction.update({
            content: "Ticket already closed.",
            embeds: [],
            components: [],
        })
        return
    }

    await interaction.update({
        content: "Closing ticket and saving transcript...",
        embeds: [],
        components: [],
    })

    const channel = interaction.channel
    let transcriptPath = null
    try {
        transcriptPath = await transcript.renderAndSave(ticket, channel)
    } catch (err) {
        console.error("[close] transcript failed:", err.message)
    }

    const closedTicket = await store.updateTicket(ticketId, {
        status: "closed",
        closedAt: Date.now(),
        closedBy: interaction.user.id,
        closedByTag: interaction.user.tag,
        transcriptPath,
    })

    // tickets-log post disabled for now — re-enable along with the
    // bootstrap side (see lib/bootstrap.js) when audit channel is wanted.
    // try {
    //     const logChannelId = state.bootstrap.logChannelId
    //     if (logChannelId && transcriptPath) {
    //         const logChannel = await interaction.client.channels.fetch(logChannelId)
    //         if (logChannel?.isTextBased()) {
    //             await logChannel.send({
    //                 embeds: [ui.transcriptLogEmbed(closedTicket)],
    //                 files: [{ attachment: transcriptPath, name: `${ticketId}.txt` }],
    //             })
    //         }
    //     }
    // } catch (err) {
    //     console.error("[close] log post failed:", err.message)
    // }

    // Delete the ticket channel. If we fail, the JSON is already marked
    // closed and the transcript is saved — manual cleanup beats inconsistency.
    try {
        await channel.delete(`Ticket ${ticketId} closed by ${interaction.user.tag}`)
    } catch (err) {
        console.error("[close] channel delete failed:", err.message)
    }
}

async function handleCloseCancel(interaction) {
    await interaction.update({
        content: "Cancelled. The ticket stays open.",
        embeds: [],
        components: [],
    })
}

// ─── helpers ───────────────────────────────────────────────────────

async function isStaff(interaction) {
    const staffRoleIds = loadStaffRoleIds()
    return interaction.member.roles.cache.some((r) => staffRoleIds.includes(r.id))
}

function collectStaffMemberIds(guild, staffRoleIds) {
    const ids = new Set()
    for (const roleId of staffRoleIds) {
        const role = guild.roles.cache.get(roleId)
        if (!role) continue
        for (const m of role.members.values()) ids.add(m.id)
    }
    return ids
}

async function resolveProduct(productId) {
    // Synthetic options (Website, etc.) bypass the product cache entirely.
    if (ui.SPECIAL_BY_ID[productId]) return ui.SPECIAL_BY_ID[productId]
    let p = products.productById(productId)
    if (p) return p
    try {
        const all = await products.listProducts()
        return all.find((x) => x.id === productId) || null
    } catch (_) {
        return null
    }
}

module.exports = {
    handleOpenButton,
    handleModalSubmit,
    handleCloseButton,
    handleCloseConfirm,
    handleCloseCancel,
}
