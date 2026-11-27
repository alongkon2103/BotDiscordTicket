// Run once on the VPS. Prints no secrets; the generated password is in a
// mode-0600 file for transfer over SSH. Existing credentials are preserved.
require("dotenv").config({ quiet: true });
const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { hashPassword } = require("../lib/multilingual/console");
async function main() {
  const dir = path.join(__dirname, "../data"),
    file = path.join(dir, "console-auth.json");
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.access(file);
    console.log("Console credentials already provisioned");
    return;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const password = crypto.randomBytes(18).toString("base64url");
  await fs.writeFile(path.join(dir, "console-password.txt"), password + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  await fs.writeFile(
    file,
    JSON.stringify(
      {
        passwordHash: await hashPassword(password),
        sessionSecret: crypto.randomBytes(48).toString("hex"),
      },
      null,
      2,
    ),
    { mode: 0o600, flag: "wx" },
  );
  console.log(
    "Provisioned console credentials in data/. Transfer console-password.txt privately; never commit or log it.",
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
