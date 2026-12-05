// Run on the bot VPS. Dry run by default; --apply edits existing messages only.
const fs = require("node:fs/promises"),
  path = require("node:path");
const { REST, Routes } = require("discord.js");
const { normalizeDiscordLinks } = require("../shared/discord-formatting.mjs");
async function repairPublishedLinks({
  state,
  rest,
  botId,
  apply = false,
  backup,
}) {
  const results = [],
    seen = new Set();
  for (const publication of Object.values(state.publications)) {
    if (publication.status !== "published" || publication.operation) continue;
    for (const messageId of publication.messageIds) {
      const route = Routes.channelMessage(publication.channelId, messageId);
      if (seen.has(route)) continue;
      seen.add(route);
      const entry = {
        publicationId: publication.id,
        channelId: publication.channelId,
        messageId,
      };
      let before;
      try {
        before = await rest.get(route);
      } catch (error) {
        if (error.code === 10008 || error.code === 10003) {
          results.push({ ...entry, status: "missing" });
          continue;
        }
        throw error;
      }
      if (before.author.id !== botId)
        throw new Error("Unexpected message author: " + messageId);
      const content = normalizeDiscordLinks(before.content);
      if (content === before.content) {
        results.push({ ...entry, status: "unchanged" });
        continue;
      }
      if (!apply) {
        results.push({ ...entry, status: "would-fix" });
        continue;
      }
      const latest = await rest.get(route);
      if (latest.content !== before.content)
        throw new Error("Message changed during repair: " + messageId);
      await backup({ ...entry, before: latest, afterContent: content });
      const after = await rest.patch(route, {
        body: { content, allowed_mentions: { parse: [], replied_user: false } },
      });
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      // CDN signatures can rotate; verify attachment identity instead of signed URLs.
      const files = (m) =>
        m.attachments.map((file) => [file.id, file.filename]);
      if (
        after.content !== content ||
        !same(files(after), files(latest)) ||
        !same(after.components, latest.components)
      )
        throw new Error("Message verification failed: " + messageId);
      results.push({ ...entry, status: "fixed" });
    }
  }
  return results;
}
async function main() {
  const root = path.resolve(__dirname, "..");
  const apply = process.argv.includes("--apply");
  if (apply) {
    const processes = JSON.parse(
      require("node:child_process").execFileSync("pm2", ["jlist"], {
        encoding: "utf8",
      }),
    );
    if (
      processes.find((p) => p.name === "botdiscord")?.pm2_env.status !==
      "stopped"
    )
      throw new Error(
        "Stop botdiscord before --apply so publishing cannot race this repair",
      );
  }
  process.loadEnvFile(path.join(root, ".env"));
  const state = JSON.parse(
    await fs.readFile(path.join(root, "data/multilingual.json"), "utf8"),
  );
  const rest = new REST({ version: "10" }).setToken(process.env.TOKEN),
    bot = await rest.get(Routes.user("@me"));
  const directory = path.join(root, ".deploy", "link-repair-" + Date.now());
  const results = await repairPublishedLinks({
    state,
    rest,
    botId: bot.id,
    apply,
    backup: async (entry) => {
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      await fs.writeFile(
        path.join(directory, entry.messageId + ".json"),
        JSON.stringify(entry, null, 2),
        { mode: 0o600, flag: "wx" },
      );
    },
  });
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.writeFile(
    path.join(directory, "result.json"),
    JSON.stringify({ apply, results }, null, 2),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      apply,
      backup: directory,
      summary: results.reduce(
        (counts, result) => ({
          ...counts,
          [result.status]: (counts[result.status] || 0) + 1,
        }),
        {},
      ),
      affected: results.filter((result) =>
        ["fixed", "would-fix", "missing"].includes(result.status),
      ),
    }),
  );
}
module.exports = { repairPublishedLinks };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
