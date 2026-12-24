import { accountState } from "./access-policy.js";
import { adminEmails } from "./auth-policy.js";

// Who may use the app. Checked on every request, not only at sign-in, so removing someone from the
// allow-list takes their open session away on their next request. ADMIN_EMAILS and the configured emergency admin always count; the
// users table adds to it (append-only, so the latest action per email wins and "remove" takes access
// away). Edge-safe on purpose: middleware imports this, so it must not touch the filesystem.
const TTL_MS = 5000;
let cache = { t: 0, v: null };
const envAdmins = () => adminEmails();

async function fromDb() {
  if(process.env.VERCEL_ENV === "preview")return null;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  const rows = [];
  // PostgREST caps a response page. Never interpret a truncated event log as current access.
  for (let offset = 0; offset < 20000; offset += 1000) {
    const r = await fetch(url + "/rest/v1/users?select=email,action,at&order=id&limit=1000&offset=" + offset, { headers: { apikey: key, authorization: "Bearer " + key }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!r.ok) return null;
    const page = await r.json();
    if (!Array.isArray(page)) return null;
    rows.push(...page);
    if (page.length < 1000) return accountState(rows);
  }
  return null; // Fail closed rather than grant access from incomplete history.
}

export async function isAllowed(email) {
  const e = String(email || "").toLowerCase().trim();
  if (!e) return false;
  if (envAdmins().has(e)) return true;
  const now = Date.now();
  if (!cache.t || now - cache.t > TTL_MS) { const m = await fromDb().catch(() => null); cache = { t: now, v: m }; }
  return !!(cache.v && cache.v.has(e));
}
export const forgetAllowList = () => { cache = { t: 0, v: null }; };
