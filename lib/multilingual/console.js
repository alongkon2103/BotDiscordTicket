const express = require("express"),
  session = require("express-session"),
  multer = require("multer");
const crypto = require("node:crypto"),
  { promisify } = require("node:util");
const fs = require("node:fs/promises"),
  path = require("node:path");
const {
  ID,
  splitContent,
  fail,
  validateDocument,
  availableLanguages,
} = require("./model");
const { inspectUpload } = require("./media");
const { adminBridge } = require("./bridge");
const scrypt = promisify(crypto.scrypt);
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex"),
    key = await scrypt(password, salt, 32);
  return `scrypt$${salt}$${key.toString("hex")}`;
}
async function verifyPassword(password, hash) {
  if (typeof password !== "string" || password.length > 256) return false;
  const [, salt, expected] = String(hash).split("$");
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expected))
    return false;
  return crypto.timingSafeEqual(
    await scrypt(password, salt, 32),
    Buffer.from(expected, "hex"),
  );
}
class ExpiringStore extends session.Store {
  constructor() {
    super();
    this.sessions = new Map();
    this.timer = setInterval(() => {
      for (const [id, s] of this.sessions)
        if (s.expires < Date.now()) this.sessions.delete(id);
    }, 60_000);
    this.timer.unref();
  }
  get(id, cb) {
    const s = this.sessions.get(id);
    cb(null, s && s.expires > Date.now() ? structuredClone(s.data) : null);
  }
  set(id, data, cb = () => {}) {
    this.sessions.set(id, {
      expires: Date.now() + 8 * 60 * 60_000,
      data: structuredClone(data),
    });
    cb();
  }
  destroy(id, cb = () => {}) {
    this.sessions.delete(id);
    cb();
  }
  touch(id, data, cb) {
    this.set(id, data, cb);
  }
}
function createConsole({
  service,
  passwordHash,
  sessionSecret,
  bridgeSecret,
  mediaDir,
  distDir,
}) {
  if (!passwordHash || !sessionSecret || sessionSecret.length < 32)
    throw new Error("Console credentials are not configured");
  const app = express(),
    attempts = new Map(),
    upload = multer({
      storage: multer.memoryStorage(),
      defParamCharset: "utf8",
      limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0 },
      streamHandler: (req, parser) =>
        req.studioBridgeBody
          ? parser.end(req.studioBridgeBody)
          : req.pipe(parser),
    });
  app.disable("x-powered-by");
  app.use(adminBridge(bridgeSecret));
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": req.studioBridge ? "SAMEORIGIN" : "DENY",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.discordapp.com https://media.discordapp.net data: blob:; connect-src 'self'; media-src 'self' blob:; frame-ancestors ${req.studioBridge ? "'self'" : "'none'"}; base-uri 'none'; form-action 'self'`,
    });
    if (
      !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(
        req.headers.host || "",
      )
    )
      return res.status(403).json({
        error: "Console is accessible only through a localhost SSH tunnel",
      });
    if (req.headers.origin) {
      try {
        const origin = new URL(req.headers.origin);
        if (
          origin.host !== req.headers.host ||
          !["http:", "https:"].includes(origin.protocol)
        )
          return res.status(403).json({ error: "Invalid origin" });
      } catch {
        return res.status(403).json({ error: "Invalid origin" });
      }
    }
    next();
  });
  app.use(express.json({ limit: "2mb" }));
  const sessionMiddleware = session({
    name: "ml.sid",
    secret: sessionSecret,
    store: new ExpiringStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: "strict",
      maxAge: 8 * 60 * 60_000,
      secure: false,
    },
  });
  app.use((req, res, next) => {
    if (req.studioBridge) {
      req.session = { authenticated: true, csrf: "aclass-admin" };
      return next();
    }
    sessionMiddleware(req, res, next);
  });
  app.get("/health", (_req, res) =>
    res.json({ ok: true, service: "multilingual-console" }),
  );
  app.get("/api/session", (req, res) => {
    req.session.csrf ||= crypto.randomBytes(24).toString("hex");
    res.json({
      authenticated: !!req.session.authenticated,
      csrf: req.session.csrf,
    });
  });
  app.use("/api", (req, res, next) => {
    if (req.path !== "/login" && !req.session.authenticated)
      return res
        .status(401)
        .json({ error: "Session expired. Sign in to continue." });
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !req.studioBridge &&
      (!req.session.csrf || req.headers["x-csrf-token"] !== req.session.csrf)
    )
      return res
        .status(403)
        .json({ error: "Invalid security token. Reload and try again." });
    next();
  });
  app.post("/api/login", async (req, res) => {
    if (req.studioBridge)
      return res.status(403).json({ error: "Use the website admin session" });
    const key = req.socket.remoteAddress,
      now = Date.now();
    let attempt = attempts.get(key);
    if (!attempt || attempt.until < now) {
      attempt = { count: 0, until: now + 15 * 60_000 };
      attempts.set(key, attempt);
    }
    if (attempt.count >= 5)
      return res
        .status(429)
        .json({ error: "Too many login attempts. Try again in 15 minutes." });
    if (!(await verifyPassword(req.body?.password, passwordHash))) {
      attempt.count++;
      return res.status(401).json({ error: "Incorrect password" });
    }
    await new Promise((resolve, reject) =>
      req.session.regenerate((e) => (e ? reject(e) : resolve())),
    );
    req.session.authenticated = true;
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    attempts.delete(key);
    res.json({ authenticated: true, csrf: req.session.csrf });
  });
  app.use("/api", (req, res, next) =>
    req.session.authenticated
      ? next()
      : res.status(401).json({ error: "Sign in to the console" }),
  );
  app.post("/api/logout", (req, res) =>
    req.studioBridge
      ? res
          .status(403)
          .json({ error: "Use the website account menu to sign out" })
      : req.session.destroy(() => {
          res.clearCookie("ml.sid");
          res.json({ ok: true });
        }),
  );
  app.get("/api/bootstrap", async (_req, res) =>
    res.json(await service.metadata()),
  );
  app.get("/api/mentions", async (req, res) =>
    res.json(await service.mentions({ q: req.query.q, ids: req.query.ids })),
  );
  app.get("/api/state", async (_req, res) => {
    const s = await service.store.read();
    res.json({
      settings: s.settings,
      documents: s.documents,
      publications: s.publications,
      media: s.media,
    });
  });
  app.post("/api/documents", async (req, res) =>
    res.json(await service.saveDocument(null, req.body)),
  );
  app.put("/api/documents/:id", async (req, res) =>
    res.json(await service.saveDocument(req.params.id, req.body)),
  );
  app.delete("/api/documents/:id", async (req, res) => {
    await service.deleteDocument(req.params.id);
    res.json({ ok: true });
  });
  app.put("/api/settings", async (req, res) =>
    res.json(await service.settings(req.body)),
  );
  app.post("/api/preview", async (req, res) => {
    const doc = validateDocument(req.body);
    res.json({
      languages: availableLanguages(doc),
      readerMode: "dropdown",
      chunks: Object.fromEntries(
        Object.keys(doc.variants).map((lang) => [
          lang,
          splitContent(doc.variants[lang].content),
        ]),
      ),
    });
  });
  app.post("/api/publish", async (req, res) => {
    if (
      !Number.isSafeInteger(req.body.expectedRevision) ||
      !ID.test(req.body.requestId || "")
    )
      fail("Preview revision and publish request ID are required");
    res.json(
      await service.publish(
        req.body.documentId,
        req.body.channelId,
        req.body.publicationId,
        req.body.ping,
        req.body.expectedRevision,
        req.body.requestId,
      ),
    );
  });
  app.post("/api/publications/:id/retry", async (req, res) =>
    res.json(await service.retry(req.params.id)),
  );
  app.post("/api/publications/:id/reconcile", async (req, res) =>
    res.json(await service.reconcile(req.params.id, req.body)),
  );
  app.post("/api/media", upload.single("file"), async (req, res) => {
    const meta = inspectUpload(req.file),
      id = crypto.randomBytes(12).toString("hex");
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, id), req.file.buffer, {
      mode: 0o600,
    });
    try {
      await service.store.mutate((s) => {
        s.media[id] = { ...meta, id, createdAt: Date.now() };
      });
    } catch (e) {
      await fs.unlink(path.join(mediaDir, id));
      throw e;
    }
    res.json({ ...meta, id });
  });
  app.get("/api/media/:id", async (req, res) => {
    if (!ID.test(req.params.id)) fail("File not found", 404);
    const media = (await service.store.read()).media[req.params.id];
    if (!media) fail("File not found", 404);
    if (/^(image|video)\//.test(media.type)) res.type(media.type);
    else res.attachment(media.name);
    res.sendFile(path.resolve(mediaDir, req.params.id));
  });
  app.use(express.static(distDir, { index: "index.html", dotfiles: "deny" }));
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use((error, _req, res, _next) => {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : error.status || 400;
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error:
        error.code === "LIMIT_FILE_SIZE"
          ? "File exceeds the 8 MiB upload limit"
          : error.message || "Request failed",
      publicationId: error.publicationId,
    });
  });
  return app;
}
module.exports = { createConsole, hashPassword, verifyPassword };
