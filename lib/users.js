import { tab } from "./store.js";
const H = ["email", "action", "by", "at"];
export const admins = () => (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
export async function listUsers() { const s = new Set(); for (const [e, a] of await tab.read("App Users", H)) { const m = String(e || "").toLowerCase().trim(); if (a === "remove") s.delete(m); else if (m) s.add(m); } return [...s]; }
// The allow-list is the ADMIN_EMAILS env var plus whatever is in the users list.
// If the store cannot answer (e.g. the list table is missing on this backend), fall back to
// the env admins rather than throwing: a store problem must never block sign-in.
export async function allowedEmails() { const listed = await listUsers().catch(() => []); return new Set([...admins(), ...listed]); }
export async function changeUser(email, action, by) { await tab.add("App Users", H, [[email.toLowerCase().trim(), action, by, new Date().toISOString()]]); }
