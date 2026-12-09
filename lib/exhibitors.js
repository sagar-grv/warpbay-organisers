// Exhibitor/participant extraction from event pages (whr-parity Phase B).
// Conservative: a name is kept only when it looks like a company, never guessed.
import * as cheerio from "cheerio";
const BAD = /^(home|about|contact|register|book|exhibit|sponsor|visit|login|sign|menu|search|read more|view|download|brochure|floor ?plan|plan|pricing|why|back|next|prev|previous|more|all|filter|apply|enquire|inquire|get|ticket|attend|speak|partner|media|venue|hotel|travel|accommodation|faq|blog|news|press|gallery|video|photo|terms|privacy|cookie|copyright|skip)/i;
const BAD_WORD = /\b(cookie|privacy|terms|newsletter|subscribe|copyright|reserved|follow us|sign up|log in|mailto|http|www\.|\.com|\.in|\.org)\b/i;
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
const looksCompany = t => { t = clean(t); if (t.length < 3 || t.length > 60) return false; if (BAD.test(t) || BAD_WORD.test(t)) return false; if ((t.match(/ /g) || []).length > 5) return false; if (!/[a-z]/i.test(t)) return false; if (/^(the|a|an) /i.test(t) && t.length < 8) return false; return true; };
// Links on an event site that likely lead to an exhibitor/participant list.
export function collectExhibitorLinks(html, base) {
  const $ = cheerio.load(html); let host; try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { return []; }
  const out = new Map();
  $("a[href]").each((_, el) => {
    let u; try { u = new URL($(el).attr("href") || "", base); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) return;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|mp3)$/i.test(u.pathname)) return;
    const t = clean($(el).text()).slice(0, 80); const m = (u.pathname + " " + t).toLowerCase();
    const hit = m.match(/exhibitor|exhibiting|who.s exhibiting|participant|vendor|attendee list|expo.?list|directory|floor ?plan|stall/);
    if (!hit) return;
    u.hash = ""; const k = u.toString(); if (out.has(k)) return;
    out.set(k, /exhibitor/.test(hit[0]) ? 0 : 1);
  });
  return [...out.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]).slice(0, 2);
}
// Company names from an exhibitor-list page: JSON-LD ItemList first, then headings/list items/links inside repeated blocks.
export function extractExhibitors(html, pageUrl) {
  const $ = cheerio.load(html); $("script,style,noscript,iframe,nav,footer,header,form").remove();
  const names = new Set();
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).contents().text());
      const walk = n => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object") { if (n["@type"] === "ListItem" && n.name) names.add(clean(n.name)); if (n["@type"] === "Organization" && n.name) names.add(clean(n.name)); for (const k of ["itemListElement", "@graph"]) if (n[k]) walk(n[k]); } };
      walk(j);
    } catch {}
  });
  const sel = "ul li, ol li, table td, .exhibitor, .exhibitors li, .company, .card, .grid > div, .list > div, article";
  $(sel).each((_, el) => {
    const $el = $(el);
    let t = clean($el.find("h1,h2,h3,h4,h5,strong,b,a").first().text()) || clean($el.contents().first().text());
    if (looksCompany(t)) names.add(t);
  });
  const out = [...names].filter(looksCompany).slice(0, 400);
  return { exhibitors: out, url: pageUrl };
}
