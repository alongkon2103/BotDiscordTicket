// Local UI test harness. No Discord login, environment secrets or external posts.
const path = require("node:path"),
  crypto = require("node:crypto"),
  fs = require("node:fs/promises");
const { createStore } = require("../lib/multilingual/store"),
  { createService } = require("../lib/multilingual/service"),
  { createConsole, hashPassword } = require("../lib/multilingual/console");
async function main() {
  const dir = path.join(__dirname, "../data-local/dev"),
    store = createStore(path.join(dir, "state.json"));
  await store.mutate((s) => {
    s.settings.testChannelId = "123456789012345678";
  });
  const messages = new Map(),
    channel = {
      id: "123456789012345678",
      name: "multilingual-test",
      guildId: "guild",
      type: 0,
      permissionsFor: () => ({ has: () => true }),
      send: async (payload) => {
        const msg = {
          id: crypto.randomBytes(8).toString("hex"),
          ...payload,
          edit: async (next) => Object.assign(msg, next),
          delete: async () => messages.delete(msg.id),
        };
        messages.set(msg.id, msg);
        return msg;
      },
      messages: { fetch: async (id) => messages.get(id) },
    };
  const guild = {
    id: "guild",
    name: "AClass · Local Preview",
    members: { me: {} },
    emojis: { fetch: async () => new Map() },
    channels: {
      fetch: async (id) => (id ? channel : new Map([[channel.id, channel]])),
    },
  };
  const client = {
      guilds: { fetch: async () => guild },
      user: { id: "local-bot" },
    },
    service = createService({
      store,
      client,
      guildId: "guild",
      mediaDir: path.join(dir, "media"),
    });
  const password = crypto.randomBytes(18).toString("base64url");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "password.txt"), password, { mode: 0o600 });
  const app = createConsole({
    service,
    passwordHash: await hashPassword(password),
    sessionSecret: crypto.randomBytes(48).toString("hex"),
    mediaDir: path.join(dir, "media"),
    distDir: path.join(__dirname, "../console-dist"),
  });
  app.listen(3711, "127.0.0.1", () =>
    console.log(
      "Local UI harness ready on 127.0.0.1:3711; password in data-local/dev/password.txt",
    ),
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
