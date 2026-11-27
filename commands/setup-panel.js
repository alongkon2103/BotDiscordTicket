// /setup-panel — admin command that posts the ticket panel into a channel.
//
// Behaviour:
//   • If a panel was deployed previously (we have its messageId in JSON),
//     delete it first so the user only ever sees one panel.
//   • Post a fresh panel into the target channel (defaults to where the
//     command was invoked).
//   • Persist {channelId, messageId} so we can clean it up next time.

const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    MessageFlags,
} = require("discord.js")
const store = require("../lib/store")
const { panelEmbed, panelButtons } = require("../lib/ui")
const { ensureParentAccess } = require("../lib/ticket-access")

// Minimum role (by hierarchy position) allowed to deploy the panel.
// Anyone whose highest role sits at or above this role's position can
// use /setup-panel; everyone else is rejected. Change here to retune.
const SETUP_PANEL_MIN_ROLE_ID = "1509994500431417466"

const data = new SlashCommandBuilder()
    .setName("setup-panel")
    .setDescription("Deploy the ticket panel in this channel (or specified channel)")
    .addChannelOption((opt) =>
        opt
            .setName("channel")
            .setDescription("Channel to post panel into (default: current)")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false),
    )
    // Surface the command in the UI only to users with Manage Channels —
    // this is just a hint. The real gate is the role-hierarchy check in
    // execute().
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)

async function execute(interaction) {
    const requiredRole = await interaction.guild.roles
        .fetch(SETUP_PANEL_MIN_ROLE_ID)
        .catch(() => null)
    if (!requiredRole) {
        await interaction.reply({
            content:
                `The gating role (id \`${SETUP_PANEL_MIN_ROLE_ID}\`) doesn't exist in this server. ` +
                `Update SETUP_PANEL_MIN_ROLE_ID in commands/setup-panel.js.`,
            flags: MessageFlags.Ephemeral,
        })
        return
    }
    if (interaction.member.roles.highest.position < requiredRole.position) {
        await interaction.reply({
            content: `You need the <@&${SETUP_PANEL_MIN_ROLE_ID}> role (or higher) to deploy the panel.`,
            flags: MessageFlags.Ephemeral,
            allowedMentions: { parse: [] },
        })
        return
    }

    const target = interaction.options.getChannel("channel") || interaction.channel
    if (!target || target.type !== ChannelType.GuildText) {
        await interaction.reply({
            content: "Target must be a text channel.",
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    await ensureParentAccess(target)

    // Best-effort delete of the previous panel — failure is fine
    // (could already be deleted or in a different channel we don't own).
    const state = await store.load()
    if (state.panel.channelId && state.panel.messageId) {
        try {
            const oldChannel = await interaction.client.channels.fetch(state.panel.channelId)
            if (oldChannel?.isTextBased()) {
                const oldMsg = await oldChannel.messages.fetch(state.panel.messageId)
                await oldMsg.delete()
            }
        } catch (err) {
            console.warn("[setup-panel] couldn't delete old panel:", err.message)
        }
    }

    const message = await target.send({
        embeds: [panelEmbed()],
        components: [panelButtons()],
    })
    await store.setPanel({ channelId: target.id, messageId: message.id })

    await interaction.editReply({
        content: `Panel deployed in <#${target.id}>.`,
    })
}

module.exports = { data, execute }
