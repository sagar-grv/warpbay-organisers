import { tab, inputUrls, addImports } from "../../../lib/store.js";
import { logAct } from "../../../lib/activity.js";
import { compat } from "../../../lib/ai.js";
import { get } from "../../../lib/scrape.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const H = ["url", "name", "topic", "status", "source", "at"];
const host = u => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const list = async () => { const m = new Map(); for (const [u, n, t, s, src, at] of await tab.read("App Discovery", H)) m.set(u, { url: u, name: n, topic: t, status: s, source: src, at }); return [...m.values()].reverse(); };
export async function GET() { return Response.json({ items: await list() }); }
// Discovery uses Gemini with Google Search grounding (allowed API use). Candidates are only suggestions in tab App Discovery: each one must be reachable and allowed by its robots.txt, and nothing is scanned until the user adds it.
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  if (b.action === "dismiss" || b.action === "add") {
    const u = String(b.url || ""); const cur = (await list()).find(x => x.url === u); if (!cur) return Response.json({ error: "unknown candidate" }, { status: 404 });
    if (b.action === "add") await addImports([u], "discovery");
    await tab.add("App Discovery", H, [[u, cur.name, cur.topic, b.action === "add" ? "added" : "dismissed", cur.source, new Date().toISOString()]]); await logAct(req, { action: b.action === "add" ? "create" : "delete", area: "discover", target: cur.name || u, detail: (b.action === "add" ? "added to the scan list: " : "dismissed suggestion: ") + u }); return Response.json({ ok: true });
  }
  const topic = String(b.topic || "").trim().slice(0, 120); if (!topic) return Response.json({ error: "Enter an industry or topic" }, { status: 400 });
  await logAct(req, { action: "run", area: "discover", target: topic, detail: "searched for new organisers" });
  const key = process.env.GEMINI_API_KEY; if (!key) return Response.json({ error: "no AI key" }, { status: 500 });
  const prompt = `Find companies that organise trade shows, exhibitions or conferences about: ${topic}. Prefer organisers in India. Only real organiser companies with their own official website, not venues, listing portals or ticket sites. Answer with one line per company in exactly this format: Company name | https://official-website. Give up to 12 lines and nothing else.`;
  const ask = (m = "gemini-2.5-flash-lite") => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }) });
  let r = await ask(); if (r.status === 429) r = await ask("gemini-2.5-flash");
  let text = "", srcNote = "Gemini + Google Search grounding; site reachable and robots.txt allows reading";
  if (r.ok) { const j = await r.json(); text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("\n"); }
  else {
    const c = await compat(prompt + " You have no web access, so only list organisers you are confident really exist.", { json: false, ms: 28000, max: 1 });
    if (!c?.text) return r.status === 429 ? Response.json({ error: "The free AI quota is used up for now. Try again later, or add an NVIDIA key." }, { status: 429 }) : Response.json({ error: "AI search failed (" + r.status + ")" }, { status: 502 });
    text = c.text; srcNote = "From the AI model's own knowledge (" + c.model + "), not a live search. Site reachable and robots.txt allows reading. Check before relying on it";
  }
  const found = []; for (const line of text.split("\n")) { const m = line.match(/^[\s*\-\d.]*\**([^|*]{2,80})\**\s*\|\s*\[?(https?:\/\/[^\s\])|]+)/); if (m) found.push([m[1].trim(), m[2].replace(/[.,;]+$/, "")]); }
  const known = new Set((await inputUrls()).map(host)); const seen = new Set((await list()).map(x => host(x.url)));
  const out = [], skipped = { known: 0, unreachable: 0 };
  await Promise.all(found.slice(0, 12).map(async ([name, u]) => {
    let origin; try { origin = new URL(u).origin; } catch { return; }
    const h = host(origin); if (known.has(h) || seen.has(h)) { skipped.known++; return; }
    const g = await get(origin, 9000).catch(() => null); if (!g || !g.ok) { skipped.unreachable++; return; }
    out.push([origin, name, topic, "candidate", srcNote, new Date().toISOString()]); seen.add(h);
  }));
  await tab.add("App Discovery", H, out);
  return Response.json({ found: found.length, added: out.length, ...skipped });
}
