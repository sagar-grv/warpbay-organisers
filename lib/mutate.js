// One gate in front of every mutating endpoint: the caller must still be allowed, the request must
// come from this site, and the change is written to the activity log by the one logging function.
// Middleware enforces the same two checks for every /api request, so a new route cannot forget them;
// this helper is for routes that want the checks and the log entry in one call.
import { whoami } from "./session.js";
import { isAllowed } from "./allow.js";
import { logAct } from "./activity.js";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function guard(req, entry = null) {
  const w = await whoami(req);
  if (!w) return Response.json({ error: "login required" }, { status: 401 });
  if (!(await isAllowed(w.email))) return Response.json({ error: "not allowed" }, { status: 403 });
  if (MUTATING.has(req.method)) {
    const origin = req.headers.get("origin"), site = req.headers.get("sec-fetch-site");
    const own = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")) + "://" + (req.headers.get("host") || new URL(req.url).host);
    if ((origin && origin !== own) || (site && site !== "same-origin" && site !== "none")) return Response.json({ error: "cross-site request refused" }, { status: 403 });
  }
  if (entry) await logAct(req, entry);
  return null;
}
