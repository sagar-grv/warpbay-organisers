// Free Gemini extraction pass. Public website text only. Every AI value is verified against the page text before it is trusted.
const MODELS = (process.env.GEMINI_MODELS || "gemini-3.1-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite").split(",");
let chain = Promise.resolve();
const GAP = 2500; // free tier is about 15 requests a minute
const slot = () => { const p = chain.then(() => new Promise(r => setTimeout(r, GAP))); chain = p.catch(() => {}); return p; };
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").replace(/\s+/g, " ").trim();
const SCHEMA = { type: "OBJECT", properties: {
  organiser: { type: "STRING", description: "yes if the site belongs to a company that organises exhibitions, trade shows, conferences, summits or awards; maybe if an association, media house or publisher that also runs events; yes also if it is a professional conference organiser or agency that organises or manages conferences, congresses, exhibitions, trade shows, summits or awards, even when it does so as a service for clients or associations; no if it is an event management or event services company focused on weddings, parties, entertainment, sports, political or other social or private events, or a stand or booth builder; else no" },
  name: { type: "STRING" },
  email: { type: "STRING", description: "best general contact email copied exactly from the text, else empty" },
  address: { type: "STRING", description: "full postal address of the organiser office copied exactly from the text, else empty" },
  events: { type: "ARRAY", items: { type: "OBJECT", properties: { name: { type: "STRING" }, date: { type: "STRING" }, venue: { type: "STRING" } }, required: ["name"] } } }, required: ["organiser", "events"] };

// Provider layer: OpenAI-compatible endpoints (NVIDIA by default, or any other via AI_COMPAT_BASE/KEY/MODEL), then Gemini.
export async function compat(prompt, { json = true, system = "", ms = 25000, max = 9 } = {}) {
  const list = [];
  if (process.env.NVIDIA_API_KEY) for (const m of (process.env.NVIDIA_MODELS || "nvidia/nemotron-3.5-bolt-e4b,nvidia/nemotron-3-ultra-550b-a55b").split(",")) list.push({ name: "nvidia", base: "https://integrate.api.nvidia.com/v1", key: process.env.NVIDIA_API_KEY, model: m.trim() });
  if (process.env.AI_COMPAT_KEY && process.env.AI_COMPAT_BASE) list.push({ name: "custom", base: process.env.AI_COMPAT_BASE, key: process.env.AI_COMPAT_KEY, model: process.env.AI_COMPAT_MODEL || "gpt-4o-mini" });
  for (const p of list.slice(0, max)) {
    try {
      const r = await fetch(p.base.replace(/\/$/, "") + "/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + p.key }, signal: AbortSignal.timeout(ms),
        body: JSON.stringify({ model: p.model, temperature: 0, max_tokens: 3000, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }] }) });
      if (!r.ok) continue; const j = await r.json(); const t = j.choices?.[0]?.message?.content || ""; if (!t) continue;
      if (!json) return { text: t, model: p.name + ":" + p.model };
      const m = t.match(/\{[\s\S]*\}/); if (!m) continue; return { data: JSON.parse(m[0]), model: p.name + ":" + p.model };
    } catch {}
  }
  return null;
}
export async function aiExtract(text, url, conditions = "") {
  const key = process.env.GEMINI_API_KEY;
  await slot();
  const prompt = `You extract facts from the text of an event organiser's website (${url}). Today is ${new Date().toISOString().slice(0, 10)}.\nRules: copy values exactly as written in the text. Never invent. Leave a field empty if it is not clearly there. Events: only specific named upcoming or current editions (a real event title, year 2026 or later or no year but clearly upcoming), not menu items, headings or sentences. Give the event title only, without a leading category tag such as Expo or Conference unless it is part of the real title. Address: only the organiser's own office postal address, never a venue or a person's title.${conditions ? `\nScreening conditions from the user, apply them to the organiser answer (say no or maybe for companies that only supply services or equipment to organisers, such as stand builders or chair or furniture suppliers): ${String(conditions).slice(0, 600)}` : ""}\n\nTEXT:\n${text}`;
  { const c = await compat(prompt + "\n\nReply with only a JSON object: {\"organiser\":\"yes|maybe|no\",\"name\":\"\",\"email\":\"\",\"address\":\"\",\"events\":[{\"name\":\"\",\"date\":\"\",\"venue\":\"\"}]}. organiser=yes if the site belongs to a company that organises exhibitions, trade shows, conferences, summits or awards; maybe if an association, media house or publisher that also runs events; yes also if it is a professional conference organiser or agency that organises or manages conferences, congresses, exhibitions, trade shows, summits or awards, even when it does so as a service for clients or associations; no if it is an event management or event services company focused on weddings, parties, entertainment, sports, political or other social or private events, or a stand or booth builder; else no. Leave a field empty if absent.", { system: "You output only valid JSON." }); if (c?.data) return { data: c.data, model: c.model }; }
  if (!key) return { skipped: "no key" };
  let limited = 0;
  for (const MODEL of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: SCHEMA } }), signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { limited++; continue; }
      if (!r.ok) continue;
      const j = await r.json(); const t = j.candidates?.[0]?.content?.parts?.[0]?.text; return { data: JSON.parse(t), model: MODEL };
    } catch (e) {}
  }
  return { skipped: limited ? "rate-limited" : "ai failed" };
}
// Keep only AI values that literally appear in the page text.
export function verify(data, text) {
  const T = norm(text), has = v => v && T.includes(norm(v));
  const out = { organiser: ["yes", "maybe", "no"].includes(String(data.organiser).toLowerCase()) ? String(data.organiser).toLowerCase() : "", name: has(data.name) ? data.name : "" };
  out.email = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(data.email || "") && has(data.email) ? data.email : "";
  out.address = data.address && data.address.length > 15 && data.address.length < 220 && has(data.address) && /\d/.test(data.address) ? data.address : "";
  out.events = (data.events || []).filter(e => e.name && e.name.length > 5 && e.name.length < 90 && has(e.name)).map(e => ({ v: e.name.trim(), date: (e.date || "").slice(0, 40), venue: has(e.venue) ? e.venue : "", src: "ai+page" })).slice(0, 8);
  return out;
}

// Reads text in a public contact/brochure image with free Gemini vision. Values are only trusted after code checks (see scrape.js), never on the AI's word alone.
export async function visionRead(b64, mime) {
  const key = process.env.GEMINI_API_KEY; if (!key) return { skipped: "no key" };
  await slot(); let limited = 0;
  for (const MODEL of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts: [{ text: "Read the text visible in this image from an event organiser's website. Return the contact email, phone number and full postal address of the organiser's office exactly as printed. Leave a field empty if it is not clearly visible. Never guess." }, { inlineData: { mimeType: mime, data: b64 } }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { email: { type: "STRING" }, phone: { type: "STRING" }, address: { type: "STRING" } } } } }), signal: AbortSignal.timeout(25000) });
      if (r.status === 429) { limited++; continue; } if (!r.ok) continue;
      const j = await r.json(); return { data: JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || "{}"), model: MODEL };
    } catch {}
  }
  return { skipped: limited ? "rate-limited" : "vision failed" };
}
