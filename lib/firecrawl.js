// Optional Firecrawl backend. OFF unless FIRECRAWL_API_KEY (hosted free plan) or FIRECRAWL_URL (self-hosted) is set.
// Used only as a second opinion for pages Crawlee reads as nearly empty (JavaScript-built sites), so the free allowance stretches.
// Hard monthly cap on credits (default 900 of the 1,000 free), counted in App Settings. Past the cap it quietly does nothing and Crawlee stays in charge.
import { tab } from "./store.js";
import { safeHost } from "./scrape.js";
const SH = ["key", "value", "at"];
export const firecrawlOn = () => !!(process.env.FIRECRAWL_API_KEY || process.env.FIRECRAWL_URL);
const ym = () => new Date().toISOString().slice(0, 7);
async function used() { const k = "firecrawl_" + ym(); let n = 0; try { for (const [a, v] of await tab.read("App Settings", SH)) if (a === k) n = +v || 0; } catch {} return n; }
async function bump(n) { await tab.add("App Settings", SH, [["firecrawl_" + ym(), String(n), new Date().toISOString()]]).catch(() => {}); }
export async function firecrawlHtml(url) {
  if (!firecrawlOn() || !(await safeHost(url))) return null;
  const cap = +process.env.FIRECRAWL_MONTHLY_CAP || 900; const n = await used(); if (n >= cap) return null;
  const base = (process.env.FIRECRAWL_URL || "https://api.firecrawl.dev").replace(/\/$/, "");
  try {
    const r = await fetch(base + "/v2/scrape", { method: "POST", headers: { "content-type": "application/json", ...(process.env.FIRECRAWL_API_KEY ? { authorization: "Bearer " + process.env.FIRECRAWL_API_KEY } : {}) }, body: JSON.stringify({ url, formats: ["rawHtml"], onlyMainContent: false, timeout: 25000 }), signal: AbortSignal.timeout(30000) });
    if (!process.env.FIRECRAWL_URL) await bump(n + 1);
    if (!r.ok) return null; const j = await r.json(); const html = j?.data?.rawHtml || j?.data?.html || ""; if (!html || html.length < 300) return null;
    return { ok: true, code: 200, url: j?.data?.metadata?.url || url, html: String(html).slice(0, 1500000) };
  } catch { return null; }
}
