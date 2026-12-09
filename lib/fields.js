// Fills gaps in the basic contact fields from the pages already fetched. Never guesses: a field stays empty unless the page shows it.
import * as cheerio from "cheerio";
import { validAddress } from "./scrape.js";
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
const GENERIC = /^(home|homepage|home page|welcome|index|main|official site|official website|untitled|loading\.*)$/i;
const SEO = /\b(best|leading|premier|top|no\.?\s?1|complaints?|reviews?|india'?s|world'?s|number one|services? in|company in|welcome|complaints|theme by|designed|developed|powered|template)\b/i;
const dedupe = s => { const h = clean(s); const m = h.match(/^(.{3,}?)\s*[-\u2013\u2014|:]\s*\1$/i); if (m) return m[1]; const m2 = h.match(/^(.{3,60}?)\1$/i); return m2 ? m2[1] : h; };
const okName = s => { const t = clean(s); return t.length >= 2 && t.length <= 60 && !GENERIC.test(t) && !SEO.test(t) && !/^https?:/i.test(t) && !/[<>{}]/.test(t) && !/[a-z]{3}[A-Z][a-z]{3}/.test(t) && t.split(" ").length <= 7; };
const norm = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, "");
const pretty = host => { const b = host.replace(/^www\./, "").split(".")[0].replace(/[-_]+/g, " "); return b.replace(/\b\w/g, c => c.toUpperCase()); };
export function betterName({ html, host, current, title, site }) {
  const $ = cheerio.load(html);
  const cands = [];
  const b0 = norm(host.replace(/^www\./, "").split(".")[0]); const hit = x => b0.length > 2 && norm(x).includes(b0);
  const ogRaw = clean(site || $('meta[property="og:site_name"]').attr("content") || ""); const ogp = ogRaw.split(/\s[-\u2013\u2014|]\s/).map(clean).filter(okName); const og = dedupe(ogp.find(hit) || ogp[0] || ""); if (okName(og)) cands.push(og);
  const app = clean($('meta[name="application-name"]').attr("content")); if (okName(app)) cands.push(app);
  const segs = clean(title || $("title").text()).split(/\s[|\-\u2013\u2014\u00bb:]\s|\s?[|\u00bb]\s?/).map(clean).filter(Boolean);
  const good = segs.filter(okName); if (good.length) cands.push(dedupe(good.find(hit) || good.sort((a, b) => a.length - b.length)[0]));
  const body = clean($("footer").text() + " " + $("body").text().slice(-3000));
  const cr = body.match(/(?:\u00a9|copyright)\s*(?:\(c\)\s*)?(?:\d{4}\s*[-\u2013]\s*)?(?:\d{4}\s*)?(?:by\s+)?([A-Z][A-Za-z0-9&.,' -]{2,50}?)(?:\.?\s*(?:All rights|All Rights|Designed|Developed|Powered|\||$)|\s{2,})/);
  if (cr) { const c = clean(cr[1]).replace(/^copyright\s*(\d{4})?\s*/i, "").replace(/[.,]$/, ""); if (okName(c)) cands.push(c); }
  if (current && okName(current)) cands.push(current);
  const base = norm(host.replace(/^www\./, "").split(".")[0]);
  const first = cands.find(c => base.length > 2 && (norm(c).includes(base) || (norm(c).length > 2 && base.includes(norm(c))))) || cands[0]; if (first) return first.slice(0, 80);
  return pretty(host);
}
const JUNK_EM = /(\.(png|jpe?g|gif|webp|svg|css|js)$|wixpress|sentry|example\.|yourdomain|domain\.com|email@|name@|user@|@2x|schema\.org|godaddy|cloudflare)/i;
export function betterEmail(html, host) {
  const $ = cheerio.load(html); const found = [];
  $("[data-cfemail]").each((_, el) => { try { const h = $(el).attr("data-cfemail"); const k = parseInt(h.slice(0, 2), 16); let s = ""; for (let i = 2; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) ^ k); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s)) found.push(s); } catch {} });
  $('a[href*="/cdn-cgi/l/email-protection#"]').each((_, el) => { try { const h = $(el).attr("href").split("#")[1]; const k = parseInt(h.slice(0, 2), 16); let s = ""; for (let i = 2; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) ^ k); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s)) found.push(s); } catch {} });
  $("script,style,noscript").remove();
  const text = clean($("body").text() + " " + $.html().replace(/<[^>]+>/g, " "));
  for (const m of text.match(/[A-Za-z0-9._%+-]+\s?(?:@|\[at\]|\(at\))\s?[A-Za-z0-9.-]+\.[a-z]{2,}/gi) || []) found.push(m.replace(/\s|\[at\]|\(at\)/g, (x) => x.trim() ? "@" : ""));
  const list = [...new Set(found.map(e => e.toLowerCase()))].filter(e => !JUNK_EM.test(e));
  const bare = host.replace(/^www\./, "");
  return list.find(e => e.endsWith("@" + bare) || e.endsWith("." + bare)) || list[0] || "";
}
export function betterPhone(html) {
  const $ = cheerio.load(html); $("script,style,noscript,svg").remove();
  const text = clean($("body").text());
  const labelled = []; for (const m of text.matchAll(/(?:call|phone|tel|mobile|mob|whatsapp|contact|helpline|enquiry|inquiry)[^0-9+]{0,20}(\+?\d[\d\s().-]{8,18}\d)/gi)) labelled.push(m[1]);
  const plus = text.match(/\+\d{1,3}[\s.-]?\(?\d{1,5}\)?(?:[\s.-]?\d{2,5}){2,4}/g) || [];
  for (const p of [...labelled, ...plus]) { const c = clean(p); const d = c.replace(/\D/g, ""); if (d.length >= 10 && d.length <= 13 && !/^(\d)\1{7,}/.test(d) && /[\s+().-]/.test(c)) return c; }
  return "";
}
export function betterAddress(html) {
  const $ = cheerio.load(html); $("script,style,noscript,svg").remove();
  const text = clean($("body").text());
  for (const m of text.match(/(?<![A-Za-z])(?:\d|#|plot|unit|office|shop|floor|gala|survey)[^|]{12,140}?\b\d{6}\b/gi) || []) if (validAddress(m) && !/^\d{1,2}\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(m) && !/\b20\d\d[A-Za-z]/.test(m)) return clean(m);
  return "";
}

// Page text often glues the next word onto an address ("a@b.comGeneral", "Indiainfo@..."). Cut only when the join is clear.
export function tidyEmail(e) {
  let x = String(e || "").trim();
  x = x.replace(/^([^@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*?\.(?:com|net|org|in|co\.in|asia|ae|io|biz|info|edu|gov|us|uk|co))(?=[A-Z]).*$/, "$1");
  x = x.replace(/^[A-Z][a-z]+(?=(?:info|contact|sales|enquiry|inquiry|admin|hello|support|marketing|events|mail)@)/, "");
  x = x.replace(/^(?:you|your|dear)\.(?=[A-Za-z])/i, ""); // glued "you.Emailcontact@..." style prefix
  if (/@example\.[a-z.]+$/i.test(x)) return ""; // documentation placeholder domain
  if (/^e-?mail/i.test(x.split("@")[0] || "")) return ""; // glued label like "Emailcontact@..."
  return x;
}
