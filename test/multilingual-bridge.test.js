const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { createConsole, hashPassword } = require("../lib/multilingual/console");
const { createStore } = require("../lib/multilingual/store");
const { bridgeHeaders } = require("../lib/multilingual/bridge");
test("signed admin bridge authenticates scoped requests, binds body, rejects replay and keeps standalone access locked", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ml-bridge-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createStore(path.join(dir, "store.json")),
    secret = "ab".repeat(32);
  const app = createConsole({
    service: { store },
    passwordHash: await hashPassword("standalone"),
    sessionSecret: "s".repeat(48),
    bridgeSecret: secret,
    mediaDir: dir,
    distDir: dir,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => new Promise((r) => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(url + "/api/state")).status, 401);
  const headers = bridgeHeaders({
    secret,
    userId: "admin-user",
    method: "GET",
    path: "/api/session",
    body: Buffer.alloc(0),
  });
  const signed = await fetch(url + "/api/session", { headers });
  assert.equal(signed.status, 200);
  assert.equal((await signed.json()).authenticated, true);
  assert.equal(signed.headers.get("set-cookie"), null);
  assert.equal(signed.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal((await fetch(url + "/api/session", { headers })).status, 403);
  const wrong = bridgeHeaders({
    secret,
    userId: "admin-user",
    method: "POST",
    path: "/api/preview",
    body: Buffer.from("{}"),
  });
  assert.equal(
    (
      await fetch(url + "/api/preview", {
        method: "POST",
        headers: { ...wrong, "content-type": "application/json" },
        body: '{"tampered":true}',
      })
    ).status,
    403,
  );
  const form = new FormData();
  form.append("file", new Blob(["test"], { type: "text/plain" }), "ประกาศ.txt");
  const req = new Request(url + "/api/media", { method: "POST", body: form });
  const body = Buffer.from(await req.arrayBuffer());
  const upload = await fetch(url + "/api/media", {
    method: "POST",
    headers: {
      ...bridgeHeaders({
        secret,
        userId: "admin-user",
        method: "POST",
        path: "/api/media",
        body,
      }),
      "content-type": req.headers.get("content-type"),
    },
    body,
  });
  assert.equal(upload.status, 200);
  assert.equal((await upload.json()).name, "ประกาศ.txt");
  const login = await fetch(url + "/api/login", {
    method: "POST",
    headers: {
      ...bridgeHeaders({
        secret,
        userId: "admin-user",
        method: "POST",
        path: "/api/login",
        body: Buffer.from("{}"),
      }),
      "content-type": "application/json",
    },
    body: "{}",
  });
  assert.equal(login.status, 403);
});
