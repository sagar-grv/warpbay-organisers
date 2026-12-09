// One URL, one task: crawl to the chosen depth, clean the evidence, decide organizer true / false / null.
// D1 home page only. D2 home page + internal navigation pages. D3 = D2 + only the HOME PAGES of external sites linked from those pages.
import * as cheerio from "cheerio";
import { crawlSite } from "./crawl.js";
import { extract, pageText, score } from "./scrape.js";
import { qualify } from "./qualify.js";
import { decide } from "./decide.js";
import { openBrowser, renderGet } from "./render.js";
import { betterName, betterEmail, betterPhone, betterAddress, tidyEmail } from "./fields.js";
export const FIELDS = [["company", "Company"], ["website", "Website"], ["email", "Email"], ["phone", "Phone"], ["address", "Address"], ["event", "Event"], ["event_date", "Event date"], ["domain_match", "Domain match"]];
const SKIP_EXT = /(facebook|instagram|linkedin|twitter|x\.com|youtube|youtu\.be|google|goo\.gl|wa\.me|whatsapp|t\.me|apple\.com|pinterest|tiktok|maps\.)/i;
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
export async function jobScan(url, { depth = 1, conditions = "", fields = [], aiFn, ...opts } = {}) {
  if (!/^https?:/i.test(url)) url = "https://" + url;
  const host = new URL(url).hostname.replace(/^www\./, "");
  const cache = await crawlSite(url, depth === 1 ? { max: 3, maxDepth: 0 } : { max: 8, maxDepth: 1 });
  let own = [...new Set([...cache.values()].filter(v => v.ok))];
  // V7: use a browser for pages that need JavaScript. Only when the plain home page has almost no readable text (free headless Chromium already in the app).
  let rendered = false;
  if (own.length && pageText(own[0].html, 3000).length < 400 && opts.render !== false) {
    let br; try { br = await openBrowser(); const r = await renderGet(br)(own[0].url, 15000); if (r?.ok && pageText(r.html, 3000).length > pageText(own[0].html, 3000).length) { own = [{ ...r, url: r.url || own[0].url }, ...own.slice(1)]; rendered = true; } } catch {} finally { try { await br?.close(); } catch {} }
  }
  if (!own.length) return { failed: true, error: [...cache.values()].find(v => v.err)?.err || "site could not be read" };
  const home = own[0];
  // External homepages (D3 only). Kept apart: they are evidence about the link, never proof the original company runs the event.
  let external = [];
  if (depth === 3) {
    const seen = new Set(); const origins = [];
    for (const p of own) { const $ = cheerio.load(p.html); $("a[href]").each((_, el) => { try { const u = new URL($(el).attr("href"), p.url); if (!/^https?:$/.test(u.protocol)) return; const h = u.hostname.replace(/^www\./, ""); if (h === host || SKIP_EXT.test(h) || seen.has(h)) return; seen.add(h); origins.push(u.origin + "/"); } catch {} }); }
    const got = await Promise.all(origins.slice(0, 6).map(o => crawlSite(o, { max: 3, maxDepth: 0, timeoutMs: 15000 }).catch(() => new Map())));
    external = got.map(m => [...m.values()].find(v => v.ok)).filter(Boolean).map(v => { const x = extract(v.html, v.url, "home"); return { url: v.url, title: clean(x.title).slice(0, 120), desc: clean(x.desc).slice(0, 200) }; });
  }
  const ex = own.map(p => { try { return { url: p.url, h: extract(p.html, p.url, "home") }; } catch { return null; } }).filter(Boolean);
  const all = { emails: [], phones: [], addresses: [], events: [] }; for (const x of ex) for (const k of Object.keys(all)) all[k].push(...x.h.found[k]);
  const s = score(all); const h0 = ex[0]?.h || { title: "", desc: "", found: {} };
  const name = clean(h0.found.name?.v || clean(h0.title).split(/\s[|\-\u2013\u2014\u00bb]\s/)[0] || host).slice(0, 80);
  const texts = own.map(p => pageText(p.html, p === home ? 5500 : 3000));
  const q = qualify({ title: h0.title, desc: h0.desc, texts, html: home.html, url: home.url, pages: own.map(p => p.url), events: s.events.list, pageEvents: ex.map(x => ({ url: x.url, events: x.h.found.events })), meta: { title: clean(h0.title).slice(0, 160), desc: clean(h0.desc).slice(0, 300) }, fetched: { ok: own.length, total: cache.size || own.length }, marked: [] });
  const ev = q.events.find(e => e.timing === "upcoming") || q.events[0] || {};
  // Gap filling: only when the main extraction found nothing. Home page first, then the other pages read at this depth.
  const fill = fn => { for (const p of own) { try { const v = fn(p.html); if (v) return v; } catch {} } return ""; };
  const hostName = new URL(home.url).hostname;
  const company = betterName({ html: home.html, host: hostName, current: h0.found.name?.v, title: h0.title, site: h0.site }) || name;
  const email = tidyEmail(s.email.v || fill(h => betterEmail(h, host))); const phone = s.phone.v || fill(betterPhone); const address0 = s.address.v || fill(betterAddress); const address = /\b\d{1,2}\s?(am|pm)\b|\b(mon|tues?|wednes|thurs?|fri|satur|sun)day\b/i.test(address0) ? "" : address0;
  const f = { company, website: home.url, email, phone, address, event: ev.name || "", event_date: ev.date || "", domain_match: q.domain.label };
  const want = fields.length ? fields : FIELDS.map(x => x[0]); const missing = want.filter(k => !f[k] && k !== "domain_match");
  const d = await decide({ url: home.url, qual: q, margin: q.yes - q.no, conditions, fields: f, text: ("PAGE META TITLE: " + clean(h0.title) + "\nPAGE META DESCRIPTION (strong signal about what the company does): " + clean(h0.desc) + "\n\n" + texts.join(" \n ")).slice(0, 12000), aiFn });
  return { organizer: d.organizer, reason: d.reason, engine: d.engine, rendered, fields: f, missing, rule: q.verdict, score: q.score, yes: q.yes, no: q.no, upcoming: q.upcomingEvent, evidence: { pages: own.map(p => p.url).slice(0, 12), external } };
}
