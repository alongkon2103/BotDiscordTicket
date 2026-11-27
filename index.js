require("dotenv").config()
const express = require("express")
const {
    Client,
    GatewayIntentBits,
    Events,
    MessageFlags,
} = require("discord.js")

const ticketing = require("./lib/ticketing")
const { bootstrap } = require("./lib/bootstrap")
const setupPanel = require("./commands/setup-panel")
const products = require("./lib/products")
const { loadStaffRoleIds } = require("./lib/config")
const { createMultilingual } = require("./lib/multilingual/runtime")

// ─── Express (existing /assignrole API) ────────────────────────────

const app = express()
app.use(express.json())

app.use((req, res, next) => {
    const start = Date.now()
    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━")
    console.log(`[REQUEST] ${req.method} ${req.url}`)
    console.log("Body:", req.body)
    console.log("API KEY:", req.headers["x-api-key"] ? "EXISTS" : "MISSING")
    res.on("finish", () => {
        const ms = Date.now() - start
        console.log(`[RESPONSE] ${res.statusCode} - ${ms}ms`)
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━\n")
    })
    next()
})

app.use((req, res, next) => {
    const apiKey = req.headers["x-api-key"]
    if (!apiKey) {
        console.log("Missing API Key")
        return res.status(401).json({ success: false, message: "Missing API Key" })
    }
    if (apiKey !== process.env.API_KEY) {
        console.log("Invalid API Key")
        return res.status(403).json({ success: false, message: "Invalid API Key" })
    }
    console.log("API Key verified")
    next()
})

// ─── Discord client ────────────────────────────────────────────────

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        // Transcript needs the bot to read channel history at close time,
        // and MessageContent is a privileged intent — enable it in the
        // Discord Developer Portal -> Bot -> Privileged Gateway Intents.
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
})

let botReady = false
const multilingual = createMultilingual(client)

client.once("ready", async () => {
    console.log(`Logged in as ${client.user.tag}`)
    try {
        if (process.env.GUILD_ID) {
            const guild = await client.guilds.fetch(process.env.GUILD_ID)
            const staffRoleIds = loadStaffRoleIds()
            if (staffRoleIds.length === 0) {
                console.warn(
                    "[startup] no staff roles loaded — tickets will be unmoderated until config/staff-roles.json is filled in",
                )
            }
            await bootstrap(guild, staffRoleIds)
        } else {
            console.warn("[startup] GUILD_ID not set — skipping ticket bootstrap")
        }
        // Warm up the Prisma connection so the first ticket-open button click
        // doesn't hit a cold pool and blow Discord's 3-second interaction window.
        try {
            const t = Date.now()
            const list = await products.listProducts()
            console.log(
                `[startup] warmed products cache (${list.length} products, ${Date.now() - t}ms)`,
            )
        } catch (err) {
            console.warn("[startup] products warmup failed:", err.message)
        }
        botReady = true
        console.log("Bot is ready to handle interactions")
        if (multilingual) {
            try { await multilingual.start() }
            catch (err) { console.error("[console] startup failed:", err.message) }
        }
    } catch (err) {
        console.error("[startup] bootstrap failed:", err)
        process.exit(1)
    }
})

// ─── Interaction dispatch ──────────────────────────────────────────

client.on(Events.InteractionCreate, async (interaction) => {
    try {
        if (!botReady) {
            if (interaction.isRepliable()) {
                await interaction
                    .reply({
                        content: "Bot is starting up, please try again in a few seconds.",
                        flags: MessageFlags.Ephemeral,
                    })
                    .catch(() => {})
            }
            console.warn("[interaction] dropped — bot not ready yet")
            return
        }

        if (multilingual && interaction.customId?.startsWith("ml:")) {
            await multilingual.handleInteraction(interaction)
            return
        }

        if (interaction.isChatInputCommand()) {
            if (interaction.commandName === "setup-panel") {
                await setupPanel.execute(interaction)
            }
            return
        }

        if (interaction.isButton()) {
            const parts = interaction.customId.split(":")
            if (parts[0] !== "ticket") return
            if (parts[1] === "open") {
                await ticketing.handleOpenButton(interaction, parts[2])
            } else if (parts[1] === "close") {
                const ticketId = parts[2]
                const action = parts[3]
                if (action === "confirm") {
                    await ticketing.handleCloseConfirm(interaction, ticketId)
                } else if (action === "cancel") {
                    await ticketing.handleCloseCancel(interaction)
                } else {
                    await ticketing.handleCloseButton(interaction, ticketId)
                }
            }
            return
        }

        if (interaction.isModalSubmit()) {
            const parts = interaction.customId.split(":")
            if (parts[0] === "ticket" && parts[1] === "submit") {
                await ticketing.handleModalSubmit(interaction, parts[2])
            }
            return
        }
    } catch (err) {
        console.error("[interaction] handler error:", err)
        // Best-effort surface to the user — swallow follow-up failure.
        try {
            const errMsg = "❌ Something went wrong. Try again or contact admin."
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content: errMsg, flags: MessageFlags.Ephemeral })
            } else if (interaction.isRepliable()) {
                await interaction.reply({ content: errMsg, flags: MessageFlags.Ephemeral })
            }
        } catch (_) {}
    }
})

// ─── /assignrole (unchanged) ───────────────────────────────────────

app.post("/assignrole", async (req, res) => {
    const startTime = Date.now()
    try {
        const { guildId, userId, roleId } = req.body
        console.log("\nASSIGN ROLE START]")
        console.log("Guild ID:", guildId)
        console.log("User ID:", userId)
        console.log("Role ID:", roleId)

        if (!guildId || !userId || !roleId) {
            console.log("Missing required fields")
            return res
                .status(400)
                .json({ success: false, message: "Missing guildId, userId or roleId" })
        }

        console.log("Fetching guild...")
        const guild = await client.guilds.fetch(guildId)
        if (!guild) {
            console.log("Guild not found")
            return res.status(404).json({ success: false, message: "Guild not found" })
        }
        console.log(`✅ Guild found: ${guild.name}`)

        console.log("Fetching member...")
        const member = await guild.members.fetch(userId)
        if (!member) {
            console.log("Member not found")
            return res.status(404).json({ success: false, message: "Member not found" })
        }
        console.log(`Member found: ${member.user.tag}`)

        console.log("🔍 Fetching role...")
        const role = await guild.roles.fetch(roleId)
        if (!role) {
            console.log("Role not found")
            return res.status(404).json({ success: false, message: "Role not found" })
        }
        console.log(`Role found: ${role.name}`)

        if (member.roles.cache.has(roleId)) {
            console.log("User already has role")
            return res
                .status(400)
                .json({ success: false, message: "User already has this role" })
        }

        console.log("Adding role...")
        await member.roles.add(role)
        const ms = Date.now() - startTime
        console.log("SUCCESS - Role assigned")
        console.log(`time: ${ms}ms`)
        console.log(`${member.user.tag} → ${role.name}`)

        return res.json({
            success: true,
            message: "Role assigned successfully",
            data: { guildId, userId, roleId, time: ms },
        })
    } catch (err) {
        console.error("\n [ERROR OCCURRED]")
        console.error(err)
        return res.status(500).json({ success: false, error: err.message })
    }
})

// ─── Boot ──────────────────────────────────────────────────────────

client.login(process.env.TOKEN)
app.listen(process.env.PORT, () => {
    console.log(`API running on port ${process.env.PORT}`)
})

// ─── Graceful shutdown ─────────────────────────────────────────────

async function shutdown(signal) {
    console.log(`\n[shutdown] received ${signal}, closing connections...`)
    try {
        await multilingual?.close()
        await products.disconnect()
    } catch (_) {}
    try {
        await client.destroy()
    } catch (_) {}
    process.exit(0)
}
process.on("SIGINT", () => shutdown("SIGINT"))
process.on("SIGTERM", () => shutdown("SIGTERM"))

process.on("unhandledRejection", (reason) => {
    console.error("[unhandledRejection]", reason)
})
