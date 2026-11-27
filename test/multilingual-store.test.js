const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createStore } = require("../lib/multilingual/store");
test("concurrent mutations survive restart and a failed mutation does not poison the queue", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "multilingual-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "content.json"),
    store = createStore(file);
  await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      store.mutate((s) => {
        s.documents[i] = { id: String(i) };
      }),
    ),
  );
  await assert.rejects(
    store.mutate(() => {
      throw new Error("rejected");
    }),
  );
  await store.mutate((s) => {
    s.settings.defaultLanguage = "en";
  });
  const saved = await createStore(file).read();
  assert.equal(Object.keys(saved.documents).length, 30);
  assert.equal(saved.settings.defaultLanguage, "en");
  saved.documents[0].id = "changed";
  assert.equal((await store.read()).documents[0].id, "0");
});
