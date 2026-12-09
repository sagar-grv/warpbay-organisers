// Keyword qualification (Sagar's ICP flow). Deterministic and explainable: every verdict lists its hits.
// Lists come from his two docs (lib/keywords.json) and can be overridden from the App Settings tab ("qualify").
import KW from "./keywords.json" with { type: "json" };
import * as cheerio from "cheerio";
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const re = k => new RegExp("(?<![a-z])" + esc(k.trim()).replace(/\s+/g, "[\\s-]+") + "s?(?![a-z])", "i");
export const DEFAULT_Q = { threshold: 25, minScore: 30 }; // this many No matches = automatic No
const cache = new Map(); const rx = k => cache.get(k) || (cache.set(k, re(k)), cache.get(k));
// Count Yes and No keyword hits in text. Entries with a bracket qualifier in the doc are skipped (they would match every organiser).
export function countKeywords(text, lists = KW) {
  const t = String(text || ""); const hit = (a) => a.filter(k => rx(k).test(t));
  const yes = [...new Set([...hit(lists.yes.strong), ...hit(lists.yes.support), ...hit(lists.yes.generic)])];
  const no = {}; let noCount = 0; const noAll = [];
  for (const [g, arr] of Object.entries(lists.no)) { const h = hit(arr); if (h.length) { no[g] = h; noCount += h.length; noAll.push(...h); } }
  return { yes, yesCount: yes.length, no, noCount, noAll, strong: hit(lists.yes.strong), service: hit(lists.service) };
}
// Verdict from the counts. Tie goes forward as "needs review" (Sagar, 2:29 PM Dec 8).
// Booth and stand builders only: shipping, freight and customs words are listed by real organisers too.
const BOOTH = /stand builder|stall fabrication|booth builder|booth design|stand design|exhibition contractor|modular stands|shell scheme/i;
// A site whose own title or meta description says it is a venue (convention/exhibition centre, bookable event space), not an organiser.
const VENUE = /convention cent(?:er|re)|exhibition cent(?:er|re)|event venue|at the venue|venue hire|book (?:the|our) venue|fairgrounds?|trade fair grounds?/i;
const venueSelf = (title, desc) => { const m = VENUE.exec(String(title || "") + " . " + String(desc || "")); return m ? m[0] : ""; };
// A site whose own title or meta description says it is a news/magazine publication about the industry, not an organiser.
const MEDIA = /(?:exhibition|expo|trade ?show|event|conference)s?\s+(?:industry\s+)?news\b|\bnews\s+(?:magazine|portal|website)\b|\bmagazine\b|\btrade publication\b/i;
const mediaSelf = (title, desc) => { const m = MEDIA.exec(String(title || "") + " . " + String(desc || "")); return m ? m[0] : ""; };
export function verdict(c, q = DEFAULT_Q) {
  const boothHits = (c.no[KW.boothGroup] || []).filter(k => BOOTH.test(k)); const booth = boothHits.length;
  if (c.noCount >= q.threshold) return { v: "No", why: c.noCount + " irrelevant keywords (auto-No at " + q.threshold + ")" };
  if (booth >= 3 && c.strong.length < 2) return { v: "No", why: "Booth or stand builder (" + boothHits.slice(0, 3).join(", ") + ")" };
  if (c.venueSelf && c.strong.length < 2) return { v: "No", why: "Describes itself as a venue (\"" + c.venueSelf + "\")" };
  if (c.mediaSelf && c.strong.length < 2) return { v: "No", why: "Describes itself as a news or media outlet (\"" + c.mediaSelf + "\")" };
  if (c.noCount > c.yesCount) return { v: "No", why: c.noCount + " No keywords vs " + c.yesCount + " Yes" };
  if (c.yesCount > c.noCount) return { v: "Next stage", why: c.yesCount + " Yes keywords vs " + c.noCount + " No" };
  return { v: "Needs review", why: "Yes and No keywords tied at " + c.yesCount };
}
// Root domain of a host or email domain. Handles common two-part suffixes (co.in, com.au ...).
const SLD = new Set(["co", "com", "org", "net", "gov", "ac", "edu", "nic", "res"]);
export function rootDomain(h) {
  h = String(h || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, ""); const p = h.split(".").filter(Boolean);
  if (p.length <= 2) return p.join("."); const n = (SLD.has(p[p.length - 2]) && p[p.length - 1].length === 2) ? 3 : 2; return p.slice(-n).join(".");
}
const EM = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,10}/gi;
const mails = (txt) => [...new Set((String(txt).match(EM) || []).map(e => e.toLowerCase()))];
// Emails inside the footer (mailto links first, then footer text read element by element so words do not glue on).
export function footerEmails(html) {
  const $ = cheerio.load(html || ""); const f = $("footer, [class*=footer], [id*=footer]"); const out = [];
  f.find("a[href^='mailto:']").each((_, e) => out.push(($(e).attr("href") || "").replace(/^mailto:/i, "").split("?")[0]));
  f.find("*").each((_, e) => { if (!$(e).children().length) out.push($(e).text()); });
  return mails(out.join(" \n "));
}
// Emails anywhere on the page, used only when the page has no readable footer.
export function pageEmails(html) {
  const $ = cheerio.load(html || ""); const out = [];
  $("a[href^='mailto:']").each((_, e) => out.push(($(e).attr("href") || "").replace(/^mailto:/i, "").split("?")[0]));
  return mails(out.join(" \n "));
}
export function domainMatch(siteUrl, emails) {
  let host = ""; try { host = new URL(siteUrl).hostname; } catch {}
  const sd = rootDomain(host); const eds = [...new Set((emails || []).map(e => rootDomain(e.split("@")[1])))];
  if (!eds.length) return { ok: null, label: "No footer email found", site: sd, email: "" };
  if (eds.includes(sd)) return { ok: true, label: "Website domain matching", site: sd, email: sd };
  return { ok: false, label: "No, domain is not matching", site: sd, email: eds[0] };
}
// Dates are free text: only year (and month when clear) are parsed. Never guess.
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function eventTiming(text, now = new Date()) {
  const t = String(text || ""); const ys = t.match(/\b(19|20)\d\d\b/g); if (!ys || new Set(ys).size > 1) return "unclear";
  const y = +ys[0]; const ms = [...new Set((t.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/g) || []).map(x => MON.indexOf(x.slice(0, 3))))];
  const cy = now.getFullYear(), cm = now.getMonth();
  if (y > cy) return "upcoming"; if (y < cy) return "past";
  if (ms.length !== 1) return "unclear"; return ms[0] >= cm ? "upcoming" : "past";
}
const EVENT_URL = /event|exhibit|expo|summit|conference|calendar|upcoming|show|fair|congress|forum/i;
const tok = t => new Set(String(t || "").toLowerCase().match(/[a-z]{4,}/g) || []);
const jac = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
// Closest of Sagar's marked organisers: 60% shared Yes keywords, 40% shared words in the meta description.
export function similarity(yesHits, desc, marked = []) {
  const y = new Set(yesHits || []), d = tok(desc); let best = null;
  for (const m of marked) { const sc = 0.6 * jac(y, new Set(m.yes || [])) + 0.4 * jac(d, tok(m.desc)); if (!best || sc > best.score) best = { url: m.url, name: m.name, score: sc }; }
  return best ? { url: best.url, name: best.name, pct: Math.round(best.score * 100) } : null;
}
// Score from the four things the ICP flow names: upcoming events, dedicated event pages, event details, accessible links. 25 points each.
export function volumeScore({ upcomingCount, eventPages, events, ok, total }) {
  const det = events.length ? events.reduce((a, e) => a + ((e.date ? 1 : 0) + (e.venue ? 1 : 0)) / 2, 0) / events.length : 0;
  const parts = { upcoming: Math.min(25, 8 * upcomingCount), eventPages: Math.min(25, 8 * eventPages), details: Math.round(25 * det), links: total ? Math.round(25 * ok / total) : 0 };
  return { score: parts.upcoming + parts.eventPages + parts.details + parts.links, parts };
}
// Meta title/description saying the site organises events itself ("conference organizing company", "exhibition organiser", "we organise trade shows").
const META_ORG = /\b(conference|exhibition|event|trade ?show|expo|summit|meeting|congress)s?\s+(organi[sz]ers?|organi[sz]ing)\b|\borgani[sz](?:e|es|ers?|ing)\s+(?:\w+\s+){0,2}(?:exhibitions?|conferences?|trade ?shows?|summits?|expos?|congress(?:es)?)\b|\b(?:leading|premier|largest)\s+(?:\w+[\s,&-]+){0,5}(?:exhibition|expo|trade ?show)(?!\s+(centre|center|venue|complex|halls?|authority))\b/i;
export const metaOrganiser = (title, desc) => { const m = META_ORG.exec(String(title || "") + " . " + String(desc || "")); return m ? m[0] : ""; };
// Full qualification of one scanned site.
export function qualify({ title = "", desc = "", texts = [], html = "", url = "", pages = [], events = [], pageEvents = [], meta = {}, fetched = { ok: 0, total: 0 }, marked = [], q = DEFAULT_Q, lists = KW }) {
  const c = countKeywords([title, desc, ...texts].join(" \n "), lists); c.venueSelf = venueSelf(title, desc); c.mediaSelf = mediaSelf(title, desc); const vd = verdict(c, q);
  let fe = footerEmails(html), outside = false; if (!fe.length) { fe = pageEmails(html); outside = !!fe.length; }
  const dm = domainMatch(url, fe); if (outside && dm.email) dm.label += " (email found outside the footer)";
  const evs = (events || []).map(e => ({ name: e.v, date: e.date || "", venue: e.venue || "", timing: eventTiming(e.date || e.v) }));
  const upcoming = evs.filter(e => e.timing === "upcoming");
  const eventPages = [...new Set((pages || []).filter(u => EVENT_URL.test(u)))].slice(0, 20);
  const pe = (pageEvents || []).map(p => { const t = (p.events || []).map(e => ({ name: e.v, date: e.date || "", timing: eventTiming(e.date || e.v) })); return { url: p.url, upcoming: t.filter(e => e.timing === "upcoming").slice(0, 6), past: t.filter(e => e.timing === "past").slice(0, 6).map(e => e.name), unclear: t.filter(e => e.timing === "unclear").length }; });
  const upPage = pe.find(p => p.upcoming.length)?.url || (upcoming.length ? (eventPages[0] || url) : "");
  const vs = volumeScore({ upcomingCount: upcoming.length, eventPages: eventPages.length, events: evs, ok: fetched.ok, total: fetched.total });
  const booth = verdict(c, q).why.startsWith("Booth");
  return { verdict: vd.v, why: vd.why, yes: c.yesCount, no: c.noCount, strongCount: c.strong.length, yesHits: c.yes.slice(0, 40), noHits: c.no, serviceHits: c.service.slice(0, 10), domain: dm, pages: [...new Set(pages || [])].slice(0, 30), eventPages, events: evs, pageEvents: pe, upcomingEvent: upcoming.length > 0, upcomingCount: upcoming.length, unclearCount: evs.filter(e => e.timing === "unclear").length, upcomingPage: upPage, score: vs.score, scoreParts: vs.parts, metaOrg: metaOrganiser(title, desc), earlyDiscard: false, irrelevant: vd.v === "No" || vs.score < (q.minScore ?? 30), boothShows: booth ? evs : [], similar: similarity(c.yes, desc, marked), meta };
}
