const fs = require("node:fs"),
  path = require("node:path");
const { createStore } = require("./store");
const { createService } = require("./service");
const { createConsole } = require("./console");
function createMultilingual(client) {
  const dataDir = path.join(__dirname, "../../data");
  const authFile = path.join(dataDir, "console-auth.json");
  if (!fs.existsSync(authFile)) return null;
  const store = createStore(path.join(dataDir, "multilingual.json"));
  const mediaDir = path.join(dataDir, "multilingual-media");
  const service = createService({
    store,
    client,
    guildId: process.env.GUILD_ID,
    mediaDir,
  });
  let server;
  return {
    async start() {
      const auth = JSON.parse(fs.readFileSync(authFile, "utf8"));
      await service.bootstrap();
      const app = createConsole({
        service,
        passwordHash: auth.passwordHash,
        sessionSecret: auth.sessionSecret,
        bridgeSecret: auth.bridgeSecret,
        mediaDir,
        distDir: path.join(__dirname, "../../console-dist"),
      });
      const port = Number(process.env.CONSOLE_PORT || 3710);
      await new Promise((resolve, reject) => {
        server = app.listen(port, "127.0.0.1", resolve);
        server.once("error", reject);
      });
      console.log(
        `[console] Message Studio ready on 127.0.0.1:${port} (private test mode until enabled in settings)`,
      );
    },
    handleInteraction: (interaction) => service.handleInteraction(interaction),
    async close() {
      if (server) await new Promise((resolve) => server.close(resolve));
    },
  };
}
module.exports = { createMultilingual };
