const crypto = require("node:crypto"),
  express = require("express");
function bridgeHeaders({
  secret,
  userId,
  method,
  path,
  body,
  timestamp = Math.floor(Date.now() / 1000),
  nonce = crypto.randomBytes(16).toString("hex"),
}) {
  const hash = crypto.createHash("sha256").update(body).digest("hex");
  const canonical = [
    method.toUpperCase(),
    path,
    userId,
    String(timestamp),
    nonce,
    hash,
  ].join("\n");
  return {
    "x-studio-user": userId,
    "x-studio-time": String(timestamp),
    "x-studio-nonce": nonce,
    "x-studio-signature": crypto
      .createHmac("sha256", secret)
      .update(canonical)
      .digest("hex"),
  };
}
function adminBridge(secret) {
  const seen = new Map(),
    raw = express.raw({ type: () => true, limit: "9mb" });
  return (req, res, next) => {
    if (!req.headers["x-studio-signature"]) return next();
    const userId = req.headers["x-studio-user"],
      time = req.headers["x-studio-time"],
      nonce = req.headers["x-studio-nonce"],
      signature = req.headers["x-studio-signature"];
    const reject = () =>
      res.status(403).json({ error: "Invalid admin bridge request" });
    if (
      !secret ||
      secret.length < 64 ||
      typeof userId !== "string" ||
      !/^[A-Za-z0-9_-]{1,80}$/.test(userId) ||
      !/^\d{10,12}$/.test(time || "") ||
      Math.abs(Date.now() / 1000 - Number(time)) > 60 ||
      !/^[a-f0-9]{32}$/.test(nonce || "") ||
      !/^[a-f0-9]{64}$/.test(signature || "")
    )
      return reject();
    for (const [id, expires] of seen) if (expires < Date.now()) seen.delete(id);
    if (seen.has(nonce)) return reject();
    raw(req, res, (error) => {
      if (error) return next(error);
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const expected = bridgeHeaders({
        secret,
        userId,
        method: req.method,
        path: req.originalUrl,
        body,
        timestamp: time,
        nonce,
      })["x-studio-signature"];
      if (
        !crypto.timingSafeEqual(
          Buffer.from(signature, "hex"),
          Buffer.from(expected, "hex"),
        )
      )
        return reject();
      if (seen.has(nonce)) return reject();
      seen.set(nonce, Date.now() + 120_000);
      req.studioBridge = { userId };
      req.studioBridgeBody = body;
      if (req.is("application/json")) {
        if (body.length > 2 * 1024 * 1024)
          return res.status(413).json({ error: "JSON body too large" });
        try {
          req.body = body.length ? JSON.parse(body.toString("utf8")) : {};
        } catch {
          return res.status(400).json({ error: "Invalid JSON" });
        }
      }
      next();
    });
  };
}
module.exports = { bridgeHeaders, adminBridge };
