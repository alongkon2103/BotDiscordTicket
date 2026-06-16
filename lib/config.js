// Load runtime config that's better kept out of .env — currently just the
// staff role list. Re-reads on every call so admins can edit the JSON
// without restarting the bot; the file is tiny so the overhead is nothing.

const fs = require("fs")
const path = require("path")

const STAFF_ROLES_FILE = path.join(__dirname, "..", "config", "staff-roles.json")

function loadStaffRoleIds() {
    let raw
    try {
        raw = fs.readFileSync(STAFF_ROLES_FILE, "utf8")
    } catch (err) {
        if (err.code === "ENOENT") {
            console.error(
                "[config] config/staff-roles.json not found — copy config/staff-roles.example.json and fill in real role IDs",
            )
        } else {
            console.error("[config] read failed:", err.message)
        }
        return []
    }
    let parsed
    try {
        parsed = JSON.parse(raw)
    } catch (err) {
        console.error("[config] staff-roles.json is invalid JSON:", err.message)
        return []
    }
    // Accept either {roles: [...]} or a bare array.
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.roles) ? parsed.roles : []
    return list
        .map((entry) => (typeof entry === "string" ? entry : entry?.id))
        .filter((id) => typeof id === "string" && id.trim().length > 0)
}

module.exports = { loadStaffRoleIds }
