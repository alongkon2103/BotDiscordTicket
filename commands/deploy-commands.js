// One-off script — run with `npm run deploy-commands` to register all
// slash commands with Discord. Re-run after editing any command's data.
//
// Registers per-guild (GUILD_ID env) for instant propagation. If you ever
// need global commands (other servers), swap Routes.applicationGuildCommands
// for Routes.applicationCommands — propagation lags up to 1 hour.

require("dotenv").config()
const { REST, Routes } = require("discord.js")
const setupPanel = require("./setup-panel")

const commands = [setupPanel.data.toJSON()]

const rest = new REST({ version: "10" }).setToken(process.env.TOKEN)

async function main() {
    if (!process.env.TOKEN) throw new Error("TOKEN missing")
    if (!process.env.GUILD_ID) throw new Error("GUILD_ID missing")

    const me = await rest.get(Routes.user("@me"))
    console.log(`Registering ${commands.length} command(s) for guild ${process.env.GUILD_ID}...`)
    await rest.put(Routes.applicationGuildCommands(me.id, process.env.GUILD_ID), {
        body: commands,
    })
    console.log("✅ Commands registered")
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
