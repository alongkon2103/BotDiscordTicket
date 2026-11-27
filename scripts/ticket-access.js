require("dotenv").config({ quiet: true })
const fs = require("node:fs/promises")
const path = require("node:path")
const { Client, Events, GatewayIntentBits } = require("discord.js")
const store = require("../lib/store")
const { ensureParentAccess, repairOpenTickets } = require("../lib/ticket-access")

const repair = process.argv.includes("--repair")
const client = new Client({ intents: [GatewayIntentBits.Guilds] })
const deadline = setTimeout(() => { console.error("Ticket access check timed out"); process.exit(1) }, 10 * 60_000)
client.once(Events.ClientReady, async () => {
    try {
        const guild = await client.guilds.fetch(process.env.GUILD_ID)
        await guild.roles.fetch()
        const state = await store.load()
        const snapshots = []
        const backup = path.join(__dirname, "../data/access-backups", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`)
        const beforeChange = async (snapshot) => {
            snapshots.push(snapshot)
            await fs.mkdir(path.dirname(backup), { recursive: true })
            await fs.writeFile(backup, JSON.stringify({ guildId: guild.id, snapshots }, null, 2))
        }
        if (repair && state.panel.channelId) {
            const panel = await guild.channels.fetch(state.panel.channelId)
            await beforeChange({ kind: "panel", id: panel.id, overwrites: panel.permissionOverwrites.cache.map((o) => o.toJSON()) })
            await ensureParentAccess(panel)
        }
        const summary = await repairOpenTickets(guild, state.tickets, {
            repair, beforeChange,
            onResult: (ticket, status, error) => console.log(JSON.stringify({ ticket: ticket.id, status, error: error?.message })),
        })
        console.log(JSON.stringify({ mode: repair ? "repair" : "audit", summary, backup: repair ? backup : undefined }))
        if (summary.failed) process.exitCode = 1
    } catch (error) {
        console.error(error.message)
        process.exitCode = 1
    } finally {
        clearTimeout(deadline)
        client.destroy()
    }
})
client.login(process.env.TOKEN).catch((error) => {
    console.error(error.message)
    clearTimeout(deadline)
    client.destroy()
    process.exitCode = 1
})
