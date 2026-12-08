import { compat } from "../../../lib/ai.js";
import { logAct } from "../../../lib/activity.js";
import { readRows, readEdits, applyEdits } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MODELS = (process.env.GEMINI_MODELS || "gemini-3.1-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite").split(",");
// Answers questions using only the rows in our sheet. No web access, no outside knowledge about the companies.
export async function POST(req) {
  const b = await req.json().catch(() => ({})); const q = String(b.question || "").slice(0, 600); if (!q) return Response.json({ error: "empty question" }, { status: 400 });
  const key = process.env.GEMINI_API_KEY; if (!key) return Response.json({ error: "AI key missing" }, { status: 500 });
  await logAct(req, { action: "ask", area: "ask ai", target: q.slice(0, 200), detail: "question to the AI assistant" });
  const ed = await readEdits(); const rows = (await readRows()).map(r => applyEdits(r, ed));
  const table = rows.filter(r => r.status === "ok").map(r => [r.name, r.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), r.org, r.type, r.email?.v || "-", r.address?.v || "-", (r.events?.list || []).slice(0, 4).map(e => e.v + (e.date ? " (" + e.date + ")" : "")).join("; ") || "-", r.overall + "%"].join(" | ")).join("\n");
  const failed = rows.filter(r => r.status !== "ok").length;
  const hist = (b.history || []).slice(-6).map(m => `${m.role === "user" ? "User" : "Assistant"}: ${String(m.text).slice(0, 500)}`).join("\n");
  const call = async (prompt, cfg) => { for (const m of MODELS) { try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, ...cfg } }), signal: AbortSignal.timeout(40000) });
    if (!r.ok) continue; const j = await r.json(); const t = j.candidates?.[0]?.content?.parts?.[0]?.text; if (t) return t.trim(); } catch {} } if (process.env.CHAT_ALLOW_COMPAT === "1") { const c = await compat(prompt, { json: false }); if (c?.text) { const t = c.text.trim(); const wantsJson = /Convert the question into a filter/.test(prompt); const m = t.match(/\{[\s\S]*\}/); return wantsJson && m ? m[0] : t; } } return null; };
  // Step 1: turn the question into an exact filter. Counting is done by code, not by the model.
  const SCHEMA = { type: "OBJECT", properties: { kind: { type: "STRING", description: "count, list or other" }, org: { type: "STRING", description: "Yes, Maybe, No or empty" }, type: { type: "STRING", description: "Conference or Exhibition/Trade show or empty" }, hasEmail: { type: "STRING", description: "yes, no or empty" }, hasAddress: { type: "STRING", description: "yes, no or empty" }, hasEvents: { type: "STRING", description: "yes, no or empty" }, minScore: { type: "NUMBER" }, text: { type: "STRING", description: "word that must appear in name, site, address, email or event names (a city, a topic), else empty" }, year: { type: "STRING", description: "year that must appear in an event name or date, else empty" } }, required: ["kind"] };
  const plan = JSON.parse((await call(`Convert the question into a filter. Set a field ONLY if the question explicitly asks for it; otherwise leave it as an empty string (never guess, never default). A city or topic goes in text over a table of event organisers (fields: org Yes/Maybe/No, type, email, address, events, score). kind=count if asked how many, list if asked which/list/show, other for anything else. Question: ${q}\n${hist ? "Context:\n" + hist : ""}`, { responseMimeType: "application/json", responseSchema: SCHEMA })) || "{}");
  const ok = rows.filter(r => r.status === "ok");
  const yn = (v, has) => v === "yes" ? has : v === "no" ? !has : true;
  if (!["Yes", "Maybe", "No"].includes(plan.org) || !new RegExp("\\b" + plan.org + "\\b", "i").test(q)) plan.org = ""; if (!["Conference", "Exhibition/Trade show"].includes(plan.type)) plan.type = "";
  const hit = ok.filter(r => (!plan.org || r.org === plan.org) && (!plan.type || r.type === plan.type) && yn(plan.hasEmail, !!r.email?.v) && yn(plan.hasAddress, !!r.address?.v) && yn(plan.hasEvents, (r.events?.list || []).length > 0) && (!plan.minScore || r.overall >= plan.minScore)
    && (!plan.text || [r.name, r.url, r.address?.v, r.email?.v, ...(r.events?.list || []).map(e => e.v + " " + (e.date || ""))].join(" ").toLowerCase().includes(plan.text.toLowerCase())) && (!plan.year || (r.events?.list || []).some(e => (e.v + " " + (e.date || "")).includes(plan.year))));
  const fmt = r => [r.name, r.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), r.org, r.type, r.email?.v || "-", r.address?.v || "-", (r.events?.list || []).slice(0, 4).map(e => e.v + (e.date ? " (" + e.date + ")" : "")).join("; ") || "-", r.overall + "%"].join(" | ");
  const cols = "Name | Site | Organiser | Type | Email | Address | Upcoming events | Confidence";
  let prompt;
  if (plan.kind === "count" || plan.kind === "list") {
    prompt = `Answer the question using only this exact result. The code already counted: ${hit.length} organisers match (out of ${ok.length} scanned sites in the table; ${failed} more sites could not be scanned). Say the number exactly as given. ${plan.kind === "list" ? "List them briefly (name and site, add email or events only if asked)." : "Do not list them unless asked."}${hit.length > 40 ? " Tell the user that you can show only the first 40 of them." : ""}\nColumns: ${cols}\nMATCHES:\n${hit.slice(0, 40).map(fmt).join("\n") || "(none)"}\n\nQuestion: ${q}`;
  } else {
    prompt = `You are the data assistant inside WarpBay's organiser database. Answer ONLY from the table below. If the answer is not in the table, say that the data does not contain it. Never invent emails, addresses or events. Do not count rows yourself; if a count is needed, say you can only give exact counts for filter-type questions. Be short.\nColumns: ${cols}\n"-" means not found. ${failed} further sites could not be scanned.\n\nTABLE:\n${ok.map(fmt).join("\n")}\n\n${hist ? "CONVERSATION:\n" + hist + "\n\n" : ""}Question: ${q}`;
  }
  const ans = await call(prompt, {});
  return ans ? Response.json({ answer: ans, rows: ok.length, matched: hit.length, plan }) : Response.json({ error: "The free AI quota is busy. Try again in a minute." }, { status: 503 });
}
