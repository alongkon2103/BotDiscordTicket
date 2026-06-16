// LINE Messaging API notifier.
//
// Sends a plain-text message either via:
//   • broadcast → to every user who has added the Official Account as a
//     friend (no LINE_TARGET set), or
//   • push → to a specific userId/groupId/roomId (LINE_TARGET set).
//
// Failures are logged but never thrown — the ticket flow must not break
// because LINE is down or misconfigured.

const LINE_API = "https://api.line.me/v2/bot/message"

async function notify(text) {
    const token = process.env.LINE_TOKEN
    if (!token) {
        console.warn("[line] LINE_TOKEN not set — skipping notification")
        return { skipped: true, reason: "no_token" }
    }

    const target = process.env.LINE_TARGET?.trim()
    const endpoint = target ? "push" : "broadcast"
    const body = target
        ? { to: target, messages: [{ type: "text", text }] }
        : { messages: [{ type: "text", text }] }

    let res
    try {
        res = await fetch(`${LINE_API}/${endpoint}`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        })
    } catch (err) {
        console.error("[line] network error:", err.message)
        return { ok: false, error: err.message }
    }

    if (!res.ok) {
        const detail = await res.text().catch(() => "")
        console.error(`[line] ${endpoint} failed: ${res.status} ${detail}`)
        return { ok: false, status: res.status, detail }
    }
    return { ok: true }
}

module.exports = { notify }
