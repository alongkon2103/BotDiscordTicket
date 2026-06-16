// Discord component builders for the ticket bot.
//
// All UI lives here so the interaction handlers stay focused on flow,
// not formatting. Anything Discord-specific (colors, custom_ids,
// embed shapes) is centralised so a change touches one file.

const {
    EmbedBuilder,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    ModalBuilder,
    LabelBuilder,
    TextInputBuilder,
    TextInputStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
} = require("discord.js")

const COLOR = {
    purchase: 0x3b82f6, // blue-500
    problem: 0xef4444, // red-500
    neutral: 0x5865f2, // blurple
    closed: 0x71717a, // zinc-500
}

const LABEL = {
    purchase: "Purchase",
    problem: "Problem",
}

// ─── customId convention ───────────────────────────────────────────
// open:<type>                          — panel button → shows modal directly
// submit:<type>                        — modal submit → creates ticket
// close:<ticketId>                     — Close button in ticket first message
// close:<ticketId>:confirm             — confirm dialog yes
// close:<ticketId>:cancel              — confirm dialog no
const CID = {
    open: (type) => `ticket:open:${type}`,
    submit: (type) => `ticket:submit:${type}`,
    close: (id) => `ticket:close:${id}`,
    closeConfirm: (id) => `ticket:close:${id}:confirm`,
    closeCancel: (id) => `ticket:close:${id}:cancel`,
}

// ─── Panel ─────────────────────────────────────────────────────────

const STORE_LOGO_URL = "https://aclassstore.com/uploads/AClassStore.png"

function panelEmbed() {
    return new EmbedBuilder()
        .setColor(COLOR.neutral)
        .setTitle("🎫 Open a Support Ticket")
        .setThumbnail(STORE_LOGO_URL)
        .setDescription(
            [
                "Pick a category below to open a private ticket with our team.",
                "",
                "🛒 **Purchase** — For payments via PayPal or any channel not offered on the store.",
                "🛠️ **Problem** — Report a bug, payment issue, or anything else that went wrong.",
            ].join("\n"),
        )
}

function panelButtons() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(CID.open("purchase"))
            .setLabel("Purchase")
            .setEmoji("🛒")
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(CID.open("problem"))
            .setLabel("Problem")
            .setEmoji("🛠️")
            .setStyle(ButtonStyle.Danger),
    )
}

// ─── Modal (Product select + Subject + Details — single step) ──────
//
// Discord modals now support select menus inside LabelBuilder, so the
// whole ticket form lives in one modal instead of the older two-step
// "panel button → gallery → modal" flow.
//
// Limits we work within:
//   • String Select caps at 25 options total.
//   • Each option label/description maxes at 100 chars.

const MODAL_PRODUCT_CAP = 25

// Synthetic dropdown entries that don't come from the products table.
// Ids are prefixed `special:` so resolveProduct() can tell them apart
// from real (numeric) product ids. The `types` field gates which ticket
// type the option shows up in — Website/Account is only meaningful for
// Problem tickets, not Purchase.
const SPECIAL_OPTIONS = [
    {
        id: "special:website",
        nameEn: "Website / Account",
        nameTh: "เว็บไซต์ / บัญชี",
        imageUrl: null,
        price: null,
        types: ["problem"],
    },
]
const SPECIAL_BY_ID = Object.fromEntries(SPECIAL_OPTIONS.map((o) => [o.id, o]))

function buildTicketModal(type, products) {
    // Special options sit at the top of the dropdown; products fill the
    // rest up to the 25-option cap.
    const specials = SPECIAL_OPTIONS.filter((o) => o.types.includes(type))
    const productSlots = MODAL_PRODUCT_CAP - specials.length
    const visibleProducts = products.slice(0, productSlots)
    if (products.length > productSlots) {
        console.warn(
            `[ui] product list > ${productSlots} — only the first ${productSlots} are selectable`,
        )
    }
    const entries = [...specials, ...visibleProducts]

    const detailsPlaceholder =
        type === "purchase"
            ? "Quantity, payment method, anything else useful..."
            : "Describe the issue, steps to reproduce, error messages..."

    // Purchase only ever lists products, so the field reads "Game".
    // Problem also surfaces non-product topics (Website/Account), so it
    // gets the broader "Topic" label.
    const selectLabel = type === "purchase" ? "Game" : "Topic"
    const selectPlaceholder =
        type === "purchase" ? "Choose a game" : "Choose a topic"

    const productSelect = new StringSelectMenuBuilder()
        .setCustomId("product")
        .setPlaceholder(selectPlaceholder)
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
            entries.map((p) => {
                const opt = new StringSelectMenuOptionBuilder()
                    .setLabel(truncate(p.nameEn, 100))
                    .setValue(String(p.id))
                if (p.nameTh && p.nameTh !== p.nameEn) {
                    opt.setDescription(truncate(p.nameTh, 100))
                }
                return opt
            }),
        )

    return new ModalBuilder()
        .setCustomId(CID.submit(type))
        .setTitle(`Open ${LABEL[type]} Ticket`)
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(selectLabel)
                .setStringSelectMenuComponent(productSelect),
            new LabelBuilder()
                .setLabel("Details")
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId("details")
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder(detailsPlaceholder)
                        .setRequired(true)
                        .setMaxLength(1000),
                ),
        )
}

// ─── Ticket first message ──────────────────────────────────────────

function ticketEmbed(ticket) {
    const embed = new EmbedBuilder()
        .setColor(COLOR[ticket.type])
        .setTitle(`${LABEL[ticket.type]} Ticket #${pad(ticket.number)}`)
        .setDescription(productDisplayName(ticket) || "_(no product)_")

    if (ticket.productImageUrl) embed.setThumbnail(ticket.productImageUrl)

    // Single ANSI block — labels in bold cyan, values in default white.
    // ANSI renders as proper colors inside Discord clients (both desktop
    // and mobile) and gives the embed a tidy "data card" look.
    embed.addFields(
        {
            name: "Info",
            value: ansiInfoBlock([
                ["Opened by", ticket.openerTag || `<@${ticket.openerId}>`],
                ["Opened at", formatDateEN(ticket.createdAt)],
            ]),
        },
    )
    const details = ticket.details?.trim()
    if (details) {
        embed.addFields({ name: "Details", value: fencedBlock(details) })
    }

    return embed
}

function closeButton(ticketId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(CID.close(ticketId))
            .setLabel("Close Ticket")
            .setStyle(ButtonStyle.Danger),
    )
}

// ─── Close confirm dialog ──────────────────────────────────────────

function closeConfirmEmbed() {
    return new EmbedBuilder()
        .setColor(COLOR.closed)
        .setTitle("Confirm Close Ticket")
        .setDescription(
            [
                "Closing this ticket will:",
                "• Save the conversation as a .txt transcript",
                "• Post the transcript to tickets-log",
                "• Delete this channel permanently",
                "",
                "Confirm?",
            ].join("\n"),
        )
}

function closeConfirmButtons(ticketId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(CID.closeConfirm(ticketId))
            .setLabel("Yes, close")
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(CID.closeCancel(ticketId))
            .setLabel("Cancel")
            .setStyle(ButtonStyle.Secondary),
    )
}

// ─── Transcript log post ───────────────────────────────────────────

function transcriptLogEmbed(ticket) {
    const embed = new EmbedBuilder()
        .setColor(COLOR.closed)
        .setTitle(`${LABEL[ticket.type]} Ticket #${pad(ticket.number)} closed`)
        .setDescription(productDisplayName(ticket) || "_(no product)_")
    if (ticket.productImageUrl) embed.setThumbnail(ticket.productImageUrl)
    embed.addFields({
        name: "Summary",
        value: ansiInfoBlock([
            ["Opened by", ticket.openerTag || `<@${ticket.openerId}>`],
            ["Opened at", formatDateEN(ticket.createdAt)],
            ["Closed by", ticket.closedByTag || `<@${ticket.closedBy}>`],
            ["Closed at", formatDateEN(ticket.closedAt)],
        ]),
    })
    return embed
}

// ─── shared formatters ─────────────────────────────────────────────

function productDisplayName(ticket) {
    if (!ticket.productName) return ""
    if (ticket.productNameTh && ticket.productNameTh !== ticket.productName) {
        return `**${ticket.productName}**\n${ticket.productNameTh}`
    }
    return `**${ticket.productName}**`
}

function truncate(s, max) {
    if (!s) return s
    return s.length > max ? s.slice(0, max - 1) + "…" : s
}

// Discord ANSI escape: 1;36 = bold cyan. The `ansi` code block renders
// these as actual colors, otherwise the literal escape sequence shows.
const ANSI_LABEL = "[1;36m"
const ANSI_RESET = "[0m"

function ansiInfoBlock(rows) {
    const labelWidth = Math.max(...rows.map(([k]) => k.length))
    const lines = rows.map(([label, value]) => {
        // The padding has to happen on the raw label before adding the
        // ANSI wrapper, or Discord counts the escape codes in the width
        // and the columns drift apart.
        const paddedLabel = label.padEnd(labelWidth)
        return `${ANSI_LABEL}${paddedLabel}${ANSI_RESET}  ${value}`
    })
    return "```ansi\n" + lines.join("\n") + "\n```"
}

// Plain triple-backtick block — used where ANSI labels don't add value
// (e.g. user-supplied paragraph text). We escape any embedded ``` so the
// block can't be closed early by user input.
function fencedBlock(text) {
    const safe = String(text).replace(/```/g, "ʼʼʼ")
    // Field value cap is 1024, the wrapper adds about 8 chars.
    return "```\n" + truncate(safe, 1010) + "\n```"
}

// English date + Thai-clock time. Discord's <t:..:F> renders in the
// viewer's locale (giving Thai users a Buddhist-Era date) so we render
// the string ourselves: English month/year for readability across staff,
// Bangkok time with the Thai "น." suffix because the customer base reads
// the clock locally.
function formatDateEN(timestamp) {
    if (!timestamp) return "—"
    const parts = new Date(timestamp).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Bangkok",
    })
    return `${parts} น.`
}

function pad(n) {
    return String(n).padStart(3, "0")
}

module.exports = {
    COLOR,
    LABEL,
    CID,
    SPECIAL_BY_ID,
    panelEmbed,
    panelButtons,
    buildTicketModal,
    ticketEmbed,
    closeButton,
    closeConfirmEmbed,
    closeConfirmButtons,
    transcriptLogEmbed,
    pad,
}
