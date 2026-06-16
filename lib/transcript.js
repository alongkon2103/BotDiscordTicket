// Render a ticket channel's conversation to a plain-text transcript.
//
// Format is deliberately readable in any editor (no markdown rendering
// required) and aimed at "what happened in this ticket" rather than
// "perfect chronological replay" — e.g. we don't preserve message edits
// or replies, just the final state of each message.

const fs = require("fs/promises")
const path = require("path")
const { LABEL } = require("./ui")

const TRANSCRIPT_DIR = path.join(__dirname, "..", "data", "transcripts")

async function renderAndSave(ticket, channel) {
    const messages = await fetchAllMessages(channel)
    const text = renderText(ticket, messages)

    await fs.mkdir(TRANSCRIPT_DIR, { recursive: true })
    const file = path.join(TRANSCRIPT_DIR, `${ticket.id}.txt`)
    await fs.writeFile(file, text, "utf8")
    return file
}

// Discord caps messages.fetch() at 100 per call. Paginate from oldest
// forward by anchoring on the previous batch's earliest id.
async function fetchAllMessages(channel) {
    const collected = []
    let before
    while (true) {
        const batch = await channel.messages.fetch({ limit: 100, before })
        if (batch.size === 0) break
        collected.push(...batch.values())
        before = batch.last().id
        if (batch.size < 100) break
    }
    return collected.sort((a, b) => Number(a.createdTimestamp) - Number(b.createdTimestamp))
}

function renderText(ticket, messages) {
    const lines = []
    const opened = new Date(ticket.createdAt).toISOString()
    const closed = ticket.closedAt ? new Date(ticket.closedAt).toISOString() : "—"
    const duration = ticket.closedAt
        ? formatDuration(ticket.closedAt - ticket.createdAt)
        : "still open"
    const num = String(ticket.number).padStart(3, "0")

    const topicLabel =
        ticket.productNameTh && ticket.productNameTh !== ticket.productName
            ? `${ticket.productName || "(unknown)"} / ${ticket.productNameTh}`
            : ticket.productName || "(unknown)"

    lines.push("─".repeat(70))
    lines.push(`Ticket #${num} — ${LABEL[ticket.type]}`)
    lines.push(`Topic:       ${topicLabel}`)
    lines.push(`Opened by:   ${ticket.openerTag || ticket.openerId} (${ticket.openerId})`)
    lines.push(`Opened at:   ${opened}`)
    lines.push(`Closed at:   ${closed}`)
    lines.push(`Closed by:   ${ticket.closedByTag || ticket.closedBy || "—"}`)
    lines.push(`Duration:    ${duration}`)
    lines.push("─".repeat(70))
    lines.push("")
    if (ticket.details?.trim()) {
        lines.push("Initial details:")
        lines.push(ticket.details.trim())
        lines.push("")
        lines.push("─".repeat(70))
    }

    for (const m of messages) {
        const t = new Date(Number(m.createdTimestamp)).toISOString().replace("T", " ").slice(0, 19)
        const author = m.author?.bot
            ? `[BOT] ${m.author.username}`
            : `${m.author?.username || "unknown"}#${m.author?.discriminator ?? "0"}`
        const content = m.content?.trim() ? m.content : "(no text)"
        lines.push(`[${t}] ${author}:`)
        lines.push(indent(content, 4))
        if (m.attachments.size > 0) {
            for (const a of m.attachments.values()) {
                lines.push(`    [attachment] ${a.name} — ${a.url}`)
            }
        }
        if (m.embeds.length > 0) {
            for (const e of m.embeds) {
                const desc = e.description || e.title || "(embed)"
                lines.push(`    [embed] ${desc.replace(/\n/g, " ")}`)
            }
        }
        lines.push("")
    }

    return lines.join("\n")
}

function indent(text, n) {
    const pad = " ".repeat(n)
    return text
        .split("\n")
        .map((l) => pad + l)
        .join("\n")
}

function formatDuration(ms) {
    const s = Math.floor(ms / 1000)
    const d = Math.floor(s / 86400)
    const h = Math.floor((s % 86400) / 3600)
    const m = Math.floor((s % 3600) / 60)
    const parts = []
    if (d) parts.push(`${d}d`)
    if (h) parts.push(`${h}h`)
    if (m || (!d && !h)) parts.push(`${m}m`)
    return parts.join(" ")
}

module.exports = { renderAndSave }
