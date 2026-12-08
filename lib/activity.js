import { tab, peekRow } from "./store.js";
import { whoami } from "./session.js";
// Persistent activity log in the App Activity tab: when, who, what, on which data. Logging never blocks or breaks the action itself.
export const ACT_H = ["at", "user", "role", "action", "area", "target", "detail"];
const t = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export const nameOf = u => { const r = peekRow(u); return r?.name ? r.name : u; };
export async function actor(req) {
  try {
    const cron = process.env.CRON_SECRET; if (cron && (req.headers.get("authorization") || "") === "Bearer " + cron) return { user: "scheduler (automatic)", role: "system" };
    const w = await whoami(req); if (!w) return { user: "unknown", role: "" };
    return { user: w.email === "password" ? "password login (shared)" : w.email, role: w.admin ? "admin" : "user" };
  } catch { return { user: "unknown", role: "" }; }
}
// e: { action: create|update|delete|restore|sign-in|sign-out|export|run|ask, area, target, detail, who? }
export async function logAct(req, e) {
  try {
    const a = e.who || await actor(req);
    await tab.add("App Activity", ACT_H, [[new Date().toISOString(), a.user, a.role, t(e.action, 20), t(e.area, 30), t(e.target, 200), t(e.detail, 500)]]);
  } catch (err) { console.error("ACTIVITY LOG FAILED", err?.message); }
}
// Same log, but the caller gives up waiting after ms. Used on the sign-in path, where a slow sheet must not hold the response open.
export const logActBounded = (req, e, ms = 2500) => Promise.race([logAct(req, e), new Promise(r => setTimeout(r, ms))]).catch(() => {});
