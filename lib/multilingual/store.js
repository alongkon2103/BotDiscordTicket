const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

function createStore(file) {
  let state,
    queue = Promise.resolve();
  async function load() {
    if (state) return state;
    try {
      state = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      state = {
        version: 1,
        settings: {
          defaultLanguage: "th",
          languageOrder: ["th", "en", "ja", "zh", "ko", "vi"],
          testChannelId: null,
          production: false,
          productionChannelIds: [],
        },
        documents: {},
        publications: {},
        snapshots: {},
        media: {},
      };
    }
    return state;
  }
  async function mutate(fn) {
    const work = queue.then(async () => {
      const next = structuredClone(await load());
      const result = await fn(next);
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
      try {
        await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
        await fs.rename(tmp, file);
      } catch (error) {
        await fs.unlink(tmp).catch(() => {});
        throw error;
      }
      state = next;
      return structuredClone(result);
    });
    queue = work.catch(() => {});
    return work;
  }
  return {
    mutate,
    // A reader interaction must answer within Discord's 3-second deadline.
    // Project only its committed publication/snapshot; never wait on writes.
    select: (selector) =>
      state ? structuredClone(selector(state)) : undefined,
    read: async () => {
      await queue;
      return structuredClone(await load());
    },
  };
}
module.exports = { createStore };
