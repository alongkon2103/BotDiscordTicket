const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { createConsole, hashPassword } = require("../lib/multilingual/console");
const { createStore } = require("../lib/multilingual/store");
test("damaged optional console credentials do not throw before the ticket bot can start", async () => {
  const vm = require("node:vm"),
    nativeFs = require("node:fs"),
    runtime = { exports: {} };
  vm.runInNewContext(
    nativeFs.readFileSync(
      path.join(__dirname, "../lib/multilingual/runtime.js"),
      "utf8",
    ),
    {
      module: runtime,
      __dirname: path.join(__dirname, "../lib/multilingual"),
      process: { env: {} },
      require: (id) =>
        id === "node:fs"
          ? { existsSync: () => true, readFileSync: () => "{damaged" }
          : id === "node:path"
            ? path
            : id === "./store"
              ? { createStore: () => ({}) }
              : id === "./service"
                ? { createService: () => ({}) }
                : { createConsole: () => {} },
    },
  );
  let consoleRuntime;
  assert.doesNotThrow(() => {
    consoleRuntime = runtime.exports.createMultilingual({});
  });
  await assert.rejects(
    consoleRuntime.start(),
    /JSON|property|position|Unexpected/i,
  );
});
test("console authentication, origin, CSRF and uploads are enforced server-side", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ml-http-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createStore(path.join(dir, "state.json"));
  const app = createConsole({
    service: {
      store,
      metadata: async () => ({ settings: {} }),
      mentions: async (query) => ({ query, members: [] }),
    },
    passwordHash: await hashPassword("correct-password"),
    sessionSecret: "s".repeat(48),
    mediaDir: dir,
    distDir: dir,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => new Promise((r) => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(url + "/api/state")).status, 401);
  assert.equal((await fetch(url + "/api/mentions?q=Alex")).status, 401);
  const session = await fetch(url + "/api/session"),
    info = await session.json();
  let cookie = session.headers.get("set-cookie").split(";")[0];
  const headers = {
    "content-type": "application/json",
    cookie: cookie,
    "x-csrf-token": info.csrf,
    origin: url,
  };
  assert.equal(
    (
      await fetch(url + "/api/login", {
        method: "POST",
        headers: { ...headers, origin: "https://evil.example" },
        body: JSON.stringify({ password: "correct-password" }),
      })
    ).status,
    403,
  );
  const login = await fetch(url + "/api/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ password: "correct-password" }),
  });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];
  const logged = await (
    await fetch(url + "/api/session", { headers: { cookie } })
  ).json();
  assert.equal(logged.authenticated, true);
  const directory = await fetch(
    url + "/api/mentions?q=Alex&ids=223456789012345678",
    { headers: { cookie } },
  );
  assert.equal(directory.status, 200);
  assert.deepEqual((await directory.json()).query, {
    q: "Alex",
    ids: "223456789012345678",
  });
  assert.equal(
    (await fetch(url + "/api/state", { headers: { cookie } })).status,
    200,
  );
  assert.equal(
    (
      await fetch(url + "/api/settings", {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  const form = new FormData();
  form.append(
    "file",
    new Blob(["<script>bad</script>"], { type: "image/png" }),
    "fake.png",
  );
  assert.equal(
    (
      await fetch(url + "/api/media", {
        method: "POST",
        headers: { cookie, "x-csrf-token": logged.csrf, origin: url },
        body: form,
      })
    ).status,
    400,
  );
  const utf8 = new FormData();
  utf8.append(
    "file",
    new Blob(["ข้อความทดสอบ"], { type: "text/plain" }),
    "ประกาศ-日本語.txt",
  );
  const uploaded = await fetch(url + "/api/media", {
    method: "POST",
    headers: { cookie, "x-csrf-token": logged.csrf, origin: url },
    body: utf8,
  });
  assert.equal(uploaded.status, 200);
  assert.equal((await uploaded.json()).name, "ประกาศ-日本語.txt");
  const atom = (name, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(8 + data.length);
    return Buffer.concat([size, Buffer.from(name), data]);
  };
  const video = Buffer.concat([
    Buffer.from("000000186674797069736f6d0000000069736f6d6d703432", "hex"),
    atom(
      "moov",
      atom(
        "trak",
        atom(
          "mdia",
          atom("hdlr", Buffer.concat([Buffer.alloc(8), Buffer.from("vide")])),
        ),
      ),
    ),
    atom("mdat", Buffer.from([1])),
  ]);
  const videoForm = new FormData();
  videoForm.append("file", new Blob([video], { type: "video/mp4" }), "ไทย.mp4");
  const videoResponse = await fetch(url + "/api/media", {
    method: "POST",
    headers: { cookie, "x-csrf-token": logged.csrf, origin: url },
    body: videoForm,
  });
  assert.equal(videoResponse.status, 200);
  const videoInfo = await videoResponse.json();
  const range = await fetch(url + "/api/media/" + videoInfo.id, {
    headers: { cookie, range: "bytes=0-7" },
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-type"), "video/mp4");
  assert.equal(range.headers.get("content-range"), "bytes 0-7/" + video.length);
  assert.equal(range.headers.get("content-disposition"), null);
  assert.deepEqual(
    Buffer.from(await range.arrayBuffer()),
    video.subarray(0, 8),
  );
  assert.equal(
    (await fetch(url + "/api/media/../../.env", { headers: { cookie } }))
      .status,
    404,
  );
  assert.equal(
    (
      await fetch(url + "/api/preview", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": logged.csrf,
          origin: url,
        },
        body: "{}",
      })
    ).status,
    401,
  );
});
