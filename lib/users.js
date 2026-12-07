import { tab } from "./store.js";
const H = ["email", "action", "by", "at"];
export const admins = () => (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
export async function listUsers() { const s = new Set(); for (const [e, a] of await tab.read("App Users", H)) { const m = String(e || "").toLowerCase().trim(); if (a === "remove") s.delete(m); else if (m) s.add(m); } return [...s]; }
export async function allowedEmails() { return new Set([...admins(), ...(await listUsers())]); }
export async function changeUser(email, action, by) { await tab.add("App Users", H, [[email.toLowerCase().trim(), action, by, new Date().toISOString()]]); }
