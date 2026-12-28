import { visionRead } from "./ai.js";
import { collectExhibitorLinks, extractExhibitors } from "./exhibitors.js";
import { classifyRole } from "./decide.js";
import { qualify, countKeywords, verdict as kwVerdict } from "./qualify.js";
import { crawlSite, cacheKey } from "./crawl.js";
import { firecrawlHtml, firecrawlOn } from "./firecrawl.js";
import MARKED from "./marked.json" with { type: "json" };
import * as cheerio from "cheerio";
import { aiExtract, verify } from "./ai.js";
import dns from "node:dns/promises";
import net from "node:net";
import { Agent, fetch as httpFetch } from "undici";
const BL = new net.BlockList();
for (const [ip, p] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) BL.addSubnet(ip, p, "ipv4");
for (const [ip, p] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["64:ff9b::", 96]]) BL.addSubnet(ip, p, "ipv6");
const privIp = ip => { const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (m) return BL.check(m[1], "ipv4"); const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip); if (h) { const a = parseInt(h[1], 16), b = parseInt(h[2], 16); return BL.check(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`, "ipv4"); } return BL.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4"); };
async function readBody(r, max) { if (!r.body) return ""; const rd = r.body.getReader(); const charset=(r.headers.get("content-type")||"").match(/charset\s*=\s*["']?([^;"'\s]+)/i)?.[1];let dec;try{dec=new TextDecoder(charset||"utf-8");}catch{dec=new TextDecoder();} let out = "", n = 0; while (n < max) { const { done, value } = await rd.read(); if (done) break; n += value.length; out += dec.decode(value, { stream: true }); } try { await rd.cancel(); } catch {} return out.slice(0, max); }
// Linear-time robots pattern match (* wildcard, trailing $ anchor), no regex backtracking.
function robotMatch(pat, path) { let anchor = false; if (pat.endsWith("$")) { anchor = true; pat = pat.slice(0, -1); } const parts = pat.split("*"); let pos = 0; if (!path.startsWith(parts[0])) return false; pos = parts[0].length; for (let i = 1; i < parts.length; i++) { const part = parts[i]; if (i === parts.length - 1 && anchor) { return part === "" ? true : path.length - part.length >= pos && path.endsWith(part); } const j = path.indexOf(part, pos); if (j < 0) return false; pos = j + part.length; } return anchor ? parts.length === 1 ? path.length === pos : true : true; }
// DNS64 can return a translated IPv6 address alongside its public IPv4 record.
// DNS load balancing may return different public A answers in the same lookup.
// Discard only public translations when a native public IPv4 is available.
// Never connect to a translated address or accept private DNS records.
function translatedIPv4(address) {
  if (!net.isIPv6(address)) return null;
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const match = /^64:ff9b::([0-9a-f]+):([0-9a-f]+)$/i.exec(canonical);
  if (!match) return null;
  const high = parseInt(match[1], 16), low = parseInt(match[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}
export function publicDnsRecords(records) {
  const publicV4 = records.some(r => r.family === 4 && !privIp(r.address));
  const usable = records.filter(r => {
    const translated=translatedIPv4(r.address);
    return !(publicV4&&translated&&!privIp(translated));
  });
  if (!usable.length || usable.some(r => privIp(r.address))) throw new Error("Blocked address");
  return usable;
}
const directResolver=new dns.Resolver({timeout:2200,tries:1});
// The DoH endpoint is pinned to a public IPv4 address. Deliver the lookup
// asynchronously: a synchronous custom lookup can make Node's socket emit
// ENETUNREACH before the HTTP client's error listener is attached.
export function pinnedDohLookup(hostname,options,callback){
  queueMicrotask(()=>{
    if(hostname!=="cloudflare-dns.com")return callback(new Error("Unexpected DNS-over-HTTPS host"));
    const answer={address:"1.1.1.1",family:4};
    return options?.all?callback(null,[answer]):callback(null,answer.address,answer.family);
  });
}
const dohAgent=new Agent({connect:{autoSelectFamily:false,lookup:pinnedDohLookup}});
async function directDns(hostname) {
  const answers=await Promise.allSettled([directResolver.resolve4(hostname),directResolver.resolve6(hostname)]);
  return answers.flatMap((answer,index)=>answer.status==="fulfilled"?answer.value.map(address=>({address,family:index===0?4:6})):[]);
}
async function cloudflareDns(hostname) {
  const answers=await Promise.allSettled(["A","AAAA"].map(async type=>{
    const url=new URL("https://cloudflare-dns.com/dns-query");
    url.searchParams.set("name",hostname);url.searchParams.set("type",type);
    let response;
    try{response=await httpFetch(url,{dispatcher:dohAgent,headers:{accept:"application/dns-json"},signal:AbortSignal.timeout(3500)});}
    catch{ // Pinned 1.1.1.1 unreachable behind fake-IP proxies: same DoH host
      // over the system resolver (TLS still authenticates cloudflare-dns.com).
      response=await fetch(url,{headers:{accept:"application/dns-json"},signal:AbortSignal.timeout(9000)});}
    if(!response.ok)throw new Error("HTTPS DNS resolver returned HTTP "+response.status);
    const data=await response.json();
    if(!Number.isInteger(data.Status))throw new Error("HTTPS DNS resolver returned an invalid response");
    if(data.Status!==0&&data.Status!==3)throw new Error("HTTPS DNS resolver status "+data.Status);
    const family=type==="A"?4:6,kind=family===4?1:28;
    const records=(data.Answer||[]).filter(record=>record.type===kind&&typeof record.data==="string").map(record=>({address:record.data,family}));
    return {status:data.Status,records};
  }));
  const results=answers.filter(answer=>answer.status==="fulfilled").map(answer=>answer.value);
  const records=results.flatMap(answer=>answer.records);
  if(records.length)return {records,nxdomain:false};
  return {records,nxdomain:results.length===2&&results.every(answer=>answer.status===3),noAddress:results.length===2&&results.every(answer=>answer.status===0)};
}
const resolveCache=new Map();
export async function resolvePublic(hostname,{lookup=(host,options)=>dns.lookup(host,options),direct=directDns,doh=cloudflareDns}={}) {
  const cacheable=lookup.length>=0&&direct===directDns&&doh===cloudflareDns;
  const hit=cacheable&&resolveCache.get(hostname);
  if(hit&&Date.now()-hit.at<600000)return hit.records;
  const records=await resolvePublicUncached(hostname,{lookup,direct,doh});
  if(cacheable){if(resolveCache.size>=2000)resolveCache.delete(resolveCache.keys().next().value);resolveCache.set(hostname,{at:Date.now(),records});}
  return records;
}
async function resolvePublicUncached(hostname,{lookup,direct,doh}) {
  let records;
  try { records = await lookup(hostname, { all: true, verbatim: true }); }
  catch (e) {
    let fallback=[];
    try{fallback=await direct(hostname);}catch{}
    if(fallback.length)return publicDnsRecords(fallback);
    let https;
    try{https=await doh(hostname);}catch{}
    if(https?.records?.length)return publicDnsRecords(https.records);
    const definitiveNotFound=e.code==="ENOTFOUND"&&https?.nxdomain;
    const noAddress=e.code==="ENOTFOUND"&&https?.noAddress;
    const error = new Error(definitiveNotFound?"Domain not found (DNS)":noAddress?"DNS returned no public web address":"DNS resolution unavailable (local and HTTPS resolvers failed)");
    error.code = definitiveNotFound?"ENOTFOUND":noAddress?"ENODATA":"EAI_AGAIN";
    throw error;
  }
  // Fake-IP proxies (Clash/sandbox DNS) answer every public host with a
  // 198.18.0.0/15 benchmarking address. That is not the site's address:
  // verify real public records via direct/HTTPS DNS, connect only to those.
  // Any other private/local answer still blocks (SSRF guard intact).
  const fakeIp = a => { const q = String(a).split(".").map(Number); return q.length === 4 && q[0] === 198 && (q[1] === 18 || q[1] === 19); };
  if (records.length && records.every(r => fakeIp(r.address))) {
    let fallback = [];
    try { fallback = await direct(hostname); } catch {}
    if (fallback.length && fallback.every(r => !privIp(r.address))) return publicDnsRecords(fallback);
    let https;
    try { https = await doh(hostname); } catch {}
    if (https?.records?.length) return publicDnsRecords(https.records);
    throw new Error("Blocked address");
  }
  // A resolver may return only public DNS64 translations. Look up native A/AAAA
  // records, but never override a private or local response.
  if(records.length&&records.every(r=>translatedIPv4(r.address)&&!privIp(translatedIPv4(r.address)))){
    const native=await directDns(hostname);
    if(native.length)return publicDnsRecords([...records,...native]);
  }
  return publicDnsRecords(records);
}
async function checkPublicUrl(url) {
  const u = new URL(url);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || /^(localhost|.*\.(local|internal|localdomain))$/i.test(host)) throw new Error("Blocked address");
  if (net.isIP(host)) {
    if (privIp(host)) throw new Error("Blocked address");
    return;
  }
  await resolvePublic(host);
}
// Blocks requests to private, loopback and cloud-metadata addresses (SSRF).
export async function safeHost(url) {
  try { await checkPublicUrl(url); return true; } catch { return false; }
}
// Validate DNS at connection time as well as before following a redirect.
const publicDispatcher = new Agent({connect:{lookup(hostname,options,callback){
  resolvePublic(hostname).then(records=>{
    const usable = options.family ? records.filter(r=>r.family===options.family) : records;
    if (!usable.length) return callback(new Error("No public address for requested IP family"));
    if(options.all)return callback(null,usable);
    return callback(null,usable[0].address,usable[0].family);
  },callback);
}}});
async function safeFetch(url, opt, hops = 5) { const robotsRequest = new URL(url).pathname === "/robots.txt"; for (let i = 0; i <= hops; i++) { await checkPublicUrl(url); const r = await httpFetch(url, { ...opt, redirect: "manual", dispatcher: publicDispatcher }); if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url).href; await r.body?.cancel().catch(()=>{}); if (!robotsRequest && !(await robotsAllowed(url))) throw new Error("redirect disallowed by robots"); continue; } return r; } throw new Error("too many redirects"); }


export function pageText(html, max = 5000) { const $ = cheerio.load(html); $("script,style,noscript,svg,iframe,nav").remove(); return $("body").text().replace(/\s+/g, " ").trim().slice(0, max); }

const UA = "Mozilla/5.0 (compatible; WarpBayOrganiserScanner/1.0)";
const EV_WORD = /\b(expo|summit|conference|awards?|forum|congress|conclave|exhibition|trade ?show|trade fair|symposium|festival|roadshow|masterclass)\b/i;
const EV_BAD = /^(who|when|where|by|press|job fair|post show|challenges|about|why|how|what|our|register|download|view|read|click|learn|join|upcoming|past|visit|exhibit|book|contact|home)\b/i;
const ORG_BAD = /\b(association|federation|chamber|council|society|magazine|media|publication|publisher|news|journal)\b/i;

const robotsCache = new Map();
async function robotsRules(origin) {
  if (robotsCache.has(origin)) return robotsCache.get(origin);
  let rules = [];
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
    const r = await safeFetch(origin + "/robots.txt", { headers: { "user-agent": UA }, signal: ctl.signal });
    const ct = r.headers.get("content-type") || "";
    if (r.ok && !/html/i.test(ct)) {
      let applies = false, any = false;
      for (const line of (await readBody(r, 100000)).split(/\r?\n/)) {
        const m = line.replace(/#.*/, "").match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
        const k = m[1].toLowerCase(), v = m[2];
        if (k === "user-agent") { if (any) { applies = false; any = false; } applies = applies || v === "*" || /warpbay/i.test(v); }
        else { any = true; if (applies && (k === "disallow" || k === "allow") && v) rules.push({ allow: k === "allow", p: v }); }
      }
    }
    clearTimeout(t);
  } catch {}
  robotsCache.set(origin, rules); return rules;
}
export async function robotsAllowed(url) {
  try {
    const u = new URL(url); const rules = await robotsRules(u.origin); const path = u.pathname + u.search; let best = null;
    for (const r of rules) { if (robotMatch(r.p, path) && (!best || r.p.length > best.p.length)) best = r; }
    return !best || best.allow;
  } catch { return true; }
}

export async function get(url, ms = 12000, _upgraded = false) {
  // http inputs: try https first (live-test fix), fall back to http for http-only sites.
  if (!_upgraded && /^http:\/\//i.test(url)) {
    const upgraded = await get(url.replace(/^http:/i, "https:"), Math.min(ms, 8000), true);
    if (upgraded.ok) return upgraded;
  }
  try { await checkPublicUrl(url); } catch (e) { return { ok: false, code: 0, url, html: "", err: e.message }; }
  if (!(await robotsAllowed(url))) return { ok: false, code: 0, url, html: "", err: "robots.txt disallows" };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await safeFetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-IN,en;q=0.9" }, signal: ctl.signal });
    const ct = r.headers.get("content-type") || "";
    const okType = !ct || /text\/html|application\/xhtml/i.test(ct);
    let html = okType ? await readBody(r, 1500000) : ""; // salvage error bodies: 503 maintenance pages carry title/contacts
    // Meta-refresh "we have moved" pages: follow once to the new home so the
    // real business is classified, not the redirect notice.
    if (r.ok && okType && !_upgraded) {
      const m = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>]+)/i) || html.match(/<meta[^>]+content=["'][^"']*url=([^"'>]+)["'][^>]+http-equiv=["']?refresh/i);
      if (m) { try { const target = new URL(m[1].trim(), r.url).href; if (target !== r.url && /^https?:$/.test(new URL(target).protocol)) { const next = await get(target, ms, true); if (next.ok) return next; } } catch {} }
    }
    return { ok: r.ok && okType, code: r.status, url: r.url, html, err: !okType ? "Unsupported content type" : undefined };
  } catch (e) {
    const code = e.cause?.code || e.code;
    const detail = /CERT|TLS|SSL/i.test(code || "") ? `TLS certificate or connection error (${code})`
      : code === "UND_ERR_SOCKET" ? "Remote server closed the connection"
        : code === "ENOTFOUND" ? "Domain not found (DNS)"
        : code === "EAI_AGAIN" ? "Temporary DNS lookup failure"
          : code === "ENODATA" ? "DNS returned no public web address"
            : e.name === "AbortError" || /TIMEOUT/.test(code || "") ? "Request timeout"
              : code || e.cause?.message || e.message || e.name;
    return { ok: false, code: 0, url, html: "", err: String(detail).slice(0,120) };
  } finally { clearTimeout(t); }
}

// Only the public, same-site sitemap is used to discover additional navigation.
export async function getSitemap(url, ms=5500) {
  try {
    await checkPublicUrl(url);
    if(!await robotsAllowed(url))return null;
    const response=await safeFetch(url,{headers:{"user-agent":UA,accept:"application/xml,text/xml,application/xhtml+xml"},signal:AbortSignal.timeout(ms)});
    if(!response.ok||!/xml/i.test(response.headers.get("content-type")||"")){await response.body?.cancel().catch(()=>{});return null;}
    const xml=await readBody(response,350000);
    return {url:response.url,xml};
  }catch{return null;}
}

const clean = s => String(s || "").replace(/\s+/g, " ").trim();
const fixMoji = s => s.replace(/\u00e2\u201e\u00a2/g, "\u2122").replace(/\u00c2\u00a0/g, " ");

function jsonLd($) {
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).contents().text());
      const walk = n => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object") { out.push(n); if (n["@graph"]) walk(n["@graph"]); } };
      walk(j);
    } catch {}
  });
  return out;
}
const types = n => [].concat(n["@type"] || []).map(String);

export function extract(html, pageUrl, kind = "home") {
  const $ = cheerio.load(fixMoji(html));
  const ld = jsonLd($);
  const found = { emails: [], phones: [], addresses: [], events: [], name: null };

  // Organisation block (strongest evidence)
  for (const n of ld.filter(n => types(n).some(t => /Organization|LocalBusiness|Corporation/.test(t)))) {
    if (n.name && !found.name) found.name = { v: clean(n.name), src: "jsonld" };
    if (n.email) found.emails.push({ v: String(n.email).replace(/^mailto:/i, ""), src: "jsonld" });
    if (n.telephone) found.phones.push({ v: clean(n.telephone), src: "jsonld" });
    const a = n.address;
    if (a && typeof a === "object") {
      const s = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, a.addressCountry && (a.addressCountry.name || a.addressCountry)].filter(Boolean).map(clean).join(", ");
      if (a.streetAddress && s.length > 12) found.addresses.push({ v: s, src: "jsonld" });
    }
  }
  // Events (JSON-LD)
  for (const n of ld.filter(n => types(n).some(t => /Event$/.test(t)))) {
    const name = clean(n.name);
    if (name && n.startDate) found.events.push({ v: name, date: String(n.startDate).slice(0, 10), src: "jsonld" });
  }
  // mailto / tel links
  $('a[href^="mailto:"]').each((_, el) => {
    const e = decodeURIComponent($(el).attr("href").slice(7).split("?")[0]).trim();
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e)) found.emails.push({ v: e, src: "mailto" });
  });
  $('a[href^="tel:"]').each((_, el) => {
    const p = clean($(el).attr("href").slice(4));
    if (p.replace(/\D/g, "").length >= 8) found.phones.push({ v: p, src: "tel" });
  });
  // footer / address tag text
  const zones = ["footer", "address", ".footer", "#footer", "[class*=contact]", "[id*=contact]"];
  const zset = new Set(); let zoneText = "";
  for (const z of zones) $(z).each((_, el) => {
    if (zoneText.length > 30000) return;
    const t = clean($(el).text()).slice(0, 3000);
    if (t && !zset.has(t)) { zset.add(t); zoneText += " " + t; }
  });
  zoneText = zoneText.slice(0, 30000);
  for (const m of zoneText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/gi) || []) found.emails.push({ v: m, src: "footer-text" });
  for (const m of zoneText.match(/(?:\+\d{1,3}[\s-]?\d{2,5}[\s-]?\d{3,5}[\s-]?\d{3,5}|\b0\d{2,4}[\s-]\d{6,8}\b|\b[6-9]\d{4}[\s-]?\d{5}\b)/g) || []) {
    if (m.replace(/\D/g, "").length >= 10) found.phones.push({ v: clean(m), src: "footer-text" });
  }
  // Address: <address> tag or a footer/contact sentence with a postal code and a street cue
  $("address").each((_, el) => {
    const t = clean($(el).text());
    if (validAddress(t)) found.addresses.push({ v: t, src: kind === "contact" ? "contact-address-tag" : "address-tag" });
  });
  for (const m of zoneText.match(/(?<![A-Za-z])(?:\d|#|plot|unit|office|shop|floor|gala|survey)[^|]{12,140}?\b\d{6}\b/gi) || []) {
    if (validAddress(m)) found.addresses.push({ v: clean(m), src: kind === "contact" ? "contact-text" : "footer-text" });
  }
  // Events from headings and links
  const seen = new Set(found.events.map(e => e.v));
  $("h1,h2,h3,h4,a,strong,li").each((_, el) => {
    if (found.events.length > 30) return;
    let t = clean($(el).text()).replace(/\(opens in a new (tab|window)\)/gi, "").trim();
    if (t.length < 6 || t.length > 90 || !EV_WORD.test(t) || EV_BAD.test(t) || /[:,.]$/.test(t)) return;
    t = t.replace(/^(next|upcoming|latest|featured)\s+(summit|event|expo|conference|show)\s*:\s*/i, "");
    if (t.length < 6 || / (where|that|which|for the|to the)\b/i.test(t) || (t.match(/:/g) || []).length > 0 && t.length > 60) return;
    if (/@|https?:|privacy|terms|cookie|copyright|\u00b7|\?/i.test(t)) return;
    const yrs = t.match(/\b20[0-4]\d\b/g);
    if (yrs && Math.max(...yrs.map(Number)) < 2025) return;
    if (!yrs && !/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(t)) return;
    if (/^\d{1,2}\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(t) || /\b\d{1,2}\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+20\d\d\b.*\b(expo|conference|summit)\b/i.test(t) && t.length > 50) return;
    if (!seen.has(t)) { seen.add(t); found.events.push({ v: t, date: null, src: "page-text" }); }
  });
  const title = clean($("title").text());
  const site = clean($('meta[property="og:site_name"]').attr("content") || "");
  const desc = clean($('meta[name="description"]').attr("content") || $('meta[property="og:description"]').attr("content") || "");
  const links = { contact: null, events: null };
  $("a[href]").each((_, el) => {
    const h = $(el).attr("href"), t = clean($(el).text()).toLowerCase();
    let abs; try { abs = new URL(h, pageUrl).href; } catch { return; }
    if (/\.(pdf|jpe?g|png|gif|zip|docx?|xlsx?|pptx?|mp4)(\?|$)/i.test(abs)) return;
    if (!links.contact && /contact/.test(t + h)) links.contact = abs;
    if (!links.events && /(upcoming|events?|exhibitions?|shows?|calendar)/.test(t) && !/past/.test(t)) links.events = abs;
  });
  return { found, title, desc, links, site };
}

// A wrong address is worse than a blank one: needs a 6-digit PIN or a recognised overseas pattern, a street cue, no person/title words.
export function validAddress(t) {
  t = clean(t);
  if (/(font-?size|font-family|[{}]|\d\s?px\b|color\s*:|\bclass=|\bvar\()/i.test(t)) return false;
  if (/^[\d\s+()-]{8,}/.test(t) || /\b\d{10,}\b/.test(t) || /@/.test(t) || /\b(payment|organi[sz]er|secretariat|contact us|enquir|click|download|register|pvt\b.*\bltd\b.*\bfor\b)/i.test(t)) return false;
  if (t.length < 20 || t.length > 220) return false;
  if (/\b(ceo|director|manager|founder|head of|president|executive|mr\.?|ms\.?|mrs\.?)\b/i.test(t)) return false;
  if (!/\b\d{6}\b/.test(t) && !/\b(dubai|abu dhabi|singapore|london|new york)\b/i.test(t)) return false;
  return /\b(road|rd\.?|street|st\.?|nagar|lane|plot|floor|tower|complex|sector|marg|park|building|bldg|chowk|wadi|colony|phase|cross|avenue|centre|center|hall)\b/i.test(t);
}

const best = arr => {
  const rank = { jsonld: 4, mailto: 3, tel: 3, "address-tag": 3, "contact-address-tag": 3, "contact-text": 2, "footer-text": 2, "page-text": 1 };
  const m = new Map();
  for (const x of arr) { const k = x.v.toLowerCase().replace(/\s+/g, " "); const c = m.get(k) || { ...x, hits: 0 }; c.hits++; if ((rank[x.src] || 0) > (rank[c.src] || 0)) c.src = x.src; m.set(k, c); }
  return [...m.values()].sort((a, b) => (rank[b.src] || 0) + b.hits - ((rank[a.src] || 0) + a.hits));
};

// Confidence is evidence-based: each field gets 0-100 from its source quality and corroboration. Empty = 0, never guessed.
export function score(f) {
  const field = (list, base) => {
    if (!list.length) return { v: "", c: 0, src: "" };
    const t = list[0];
    const c = Math.min(98, base[t.src] ?? 55) + Math.min(10, (t.hits - 1) * 5);
    return { v: t.v, c: Math.min(98, c), src: t.src };
  };
  const email = field(best(f.emails), { jsonld: 90, mailto: 88, "footer-text": 78 });
  const phone = field(best(f.phones), { jsonld: 88, tel: 85, "footer-text": 70 });
  const address = field(best(f.addresses), { jsonld: 92, "address-tag": 85, "contact-address-tag": 88, "contact-text": 72, "footer-text": 68 });
  const evs = best(f.events).slice(0, 12);
  const dated = evs.filter(e => e.date).length;
  const events = { list: evs, c: evs.length ? Math.min(95, 50 + dated * 12 + evs.length * 3) : 0 };
  return { email, phone, address, events };
}

export function classify(name, desc, evNames) {
  const text = `${name} ${desc} ${evNames.join(" ")}`;
  const hasEv = evNames.length > 0, wordy = EV_WORD.test(text);
  const org = ORG_BAD.test(name) ? "Maybe" : (hasEv || (wordy && /\b(organi[sz](er|ing)|organises|presents)\b/i.test(text)) ? "Yes" : (wordy ? "Maybe" : "No"));
  const type = /\b(summit|awards?)\b/i.test(text) ? "Conference" : "Exhibition/Trade show";
  return { org, type };
}


// Connected pages: same-site links likely to hold contact details or events, then sitemap.xml as a fallback.
const LINK_HINT = /(contact|reach|enquir|inquir|about|team|exhibit|expo|event|conference|summit|visit|sponsor|partner|imprint|legal|privacy|terms|brochure|venue|schedule)/i;
export function collectLinks(html, base, skip = []) {
  const $ = cheerio.load(html); const out = new Map(); let host; try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { return []; }
  const seen = new Set(skip.map(u => String(u).split("#")[0]));
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || ""; if (/^(mailto|tel|javascript|#)/i.test(href)) return;
    let u; try { u = new URL(href, base); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) return;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|mp3)$/i.test(u.pathname)) return;
    u.hash = ""; const key = u.toString(); if (seen.has(key) || out.has(key) || u.pathname === "/" ) return;
    const t = clean($(el).text()).slice(0, 60); const m = (u.pathname + " " + t).match(LINK_HINT); if (!m) return;
    const pri = /contact|reach|enquir|inquir/i.test(m[0]) ? 0 : /about|team/i.test(m[0]) ? 1 : /event|expo|exhibit|conference|summit/i.test(m[0]) ? 2 : 3; out.set(key, pri);
  });
  return [...out.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]);
}
async function sitemapLinks(origin) {
  try {
    if (!(await robotsAllowed(origin + "/sitemap.xml"))) return [];
    const r = await safeFetch(origin + "/sitemap.xml", { headers: { "user-agent": UA, accept: "application/xml,text/xml;q=0.9,text/html;q=0.8" }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return [];
    const html = await readBody(r, 500000);
    const locs = [...String(html).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1]); const host = new URL(origin).hostname.replace(/^www\./, ""); return locs.filter(u => { try { return new URL(u).hostname.replace(/^www\./, "") === host && LINK_HINT.test(new URL(u).pathname) && !/\.(pdf|jpe?g|png|xml)$/i.test(u); } catch { return false; } }).slice(0, 4);
  } catch { return []; }
}

// PDFs (brochures, exhibitor guides): same-site .pdf links, text read with unpdf, then the same extractor as web pages.
export function collectPdfLinks(html, base) {
  const $ = cheerio.load(html); let host; try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { return []; } const out = new Map();
  $("a[href]").each((_, el) => { let u; try { u = new URL($(el).attr("href") || "", base); } catch { return; } if (!/^https?:$/.test(u.protocol) || !/\.pdf$/i.test(u.pathname) || u.hostname.replace(/^www\./, "") !== host) return; u.hash = ""; const t = clean($(el).text()); out.set(u.toString(), /(brochure|exhibit|contact|catalog|prospectus|invite|sponsor|expo|event|floor)/i.test(u.pathname + " " + t) ? 0 : 1); });
  return [...out.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]).slice(0, 2);
}
async function readBytes(r, max) { if (!r.body) return new Uint8Array(0); const rd = r.body.getReader(); const chunks = []; let n = 0; while (n < max) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; } try { await rd.cancel(); } catch {} const out = new Uint8Array(Math.min(n, max)); let o = 0; for (const c of chunks) { const t = c.subarray(0, out.length - o); out.set(t, o); o += t.length; if (o >= out.length) break; } return out; }
export async function pdfText(url, ms = 15000) {
  if (!(await robotsAllowed(url))) return "";
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await safeFetch(url, { headers: { "user-agent": UA, accept: "application/pdf" }, signal: ctl.signal }); if (!r.ok) return "";
    if (!/pdf/i.test(r.headers.get("content-type") || "")) return "";
    const bytes = await readBytes(r, 3 * 1024 * 1024); if (bytes.length < 200 || String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") return "";
    const { extractText, getDocumentProxy } = await import("unpdf"); const pdf = await getDocumentProxy(bytes); const { text } = await extractText(pdf, { mergePages: true });
    return String(text || "").replace(/\s+/g, " ").slice(0, 20000);
  } catch { return ""; } finally { clearTimeout(t); }
}
export function extractFromPdfText(text, url) {
  const esc = text.replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
  const x = extract(`<html><body><footer>${esc}</footer></body></html>`, url, "contact");
  for (const k of ["emails", "phones", "addresses", "events"]) x.found[k] = x.found[k].map(f => ({ ...f, src: "pdf" }));
  return x;
}
// Images (contact banners, brochures posted as pictures): read with free Gemini vision, accepted only if the value passes strict code checks.
export function collectImageLinks(html, base) {
  const $ = cheerio.load(html); const out = [];
  $("img[src]").each((_, el) => { const src = $(el).attr("src") || ""; if (/^data:/.test(src) || /\.(svg|gif|ico)(\?|$)/i.test(src)) return; let u; try { u = new URL(src, base); } catch { return; } if (!/^https?:$/.test(u.protocol)) return;
    const hint = [src, $(el).attr("alt"), $(el).attr("class"), $(el).attr("id"), $(el).closest("footer,[class*=contact],[id*=contact],[class*=footer]").length ? "contact" : ""].join(" ");
    if (/(logo|icon|sprite|avatar|flag|banner-ad|social|payment|mail\.|phone|btn|button)/i.test(src + " " + ($(el).attr("class") || ""))) return;
    if (/(contact|address|enquir|inquir|reach|location|brochure|flyer|poster|visit)/i.test(hint)) out.push(u.toString()); });
  return [...new Set(out)].slice(0, 2);
}
export async function imageContacts(urls, siteHost) {
  const found = { emails: [], phones: [], addresses: [] };
  for (const u of urls) {
    try {
      if (!(await safeHost(u))) continue; const same = new URL(u).hostname.replace(/^www\./, "").endsWith(siteHost); if (same && !(await robotsAllowed(u))) continue;
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      const r = await safeFetch(u, { headers: { "user-agent": UA, accept: "image/*" }, signal: ctl.signal }); if (!r.ok) { clearTimeout(t); continue; }
      const mime = (r.headers.get("content-type") || "").split(";")[0]; if (!/^image\/(jpeg|png|webp)$/.test(mime)) continue;
      const bytes = await readBytes(r, 1.5 * 1024 * 1024); clearTimeout(t); if (bytes.length < 3000) continue;
      const v = await visionRead(Buffer.from(bytes).toString("base64"), mime); if (!v.data) { if (v.skipped === "rate-limited") break; continue; }
      const e = String(v.data.email || "").trim(); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) && e.split("@")[1].toLowerCase().replace(/^www\./, "").endsWith(siteHost.split(".").slice(-2).join("."))) found.emails.push({ v: e, src: "image-ai", hits: 1 });
      const a = clean(String(v.data.address || "")); if (validAddress(a)) found.addresses.push({ v: a, src: "image-ai", hits: 1 });
      const ph = String(v.data.phone || "").trim(); if (/^[+\d][\d\s().-]{8,18}$/.test(ph)) found.phones.push({ v: clean(ph), src: "image-ai", hits: 1 });
    } catch {}
  }
  return { found: { ...found, events: [], name: null } };
}
// YouTube (free, no key): embedded or linked videos on the page. Title and description from the public watch page, captions when the video has them.
export function collectYoutubeIds(html) {
  const ids = new Set(); for (const m of String(html).matchAll(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?[^"'\s]*v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g)) ids.add(m[1]);
  return [...ids].slice(0, 2);
}
export async function youtubeText(id) {
  try {
    const u = "https://www.youtube.com/watch?v=" + id; if (!(await robotsAllowed(u))) return null;
    const r = await safeFetch(u, { headers: { "user-agent": UA, "accept-language": "en" }, signal: AbortSignal.timeout(12000) }); if (!r.ok) return null;
    const html = new TextDecoder().decode(await readBytes(r, 1.5 * 1024 * 1024));
    const m = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});\s*(?:var|<\/script>)/); if (!m) return null; const j = JSON.parse(m[1]);
    const title = j.videoDetails?.title || "", desc = j.videoDetails?.shortDescription || ""; let transcript = "";
    const tr = j.captions?.playerCaptionsTracklistRenderer?.captionTracks?.[0]?.baseUrl;
    if (tr && /^https:\/\/www\.youtube\.com\//.test(tr)) { try { const c = await safeFetch(tr + "&fmt=json3", { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) }); if (c.ok) { const cj = await c.json(); transcript = (cj.events || []).map(e => (e.segs || []).map(x => x.utf8).join("")).join(" ").replace(/\s+/g, " ").slice(0, 8000); } } catch {} }
    return { id, title, desc, transcript };
  } catch { return null; }
}
export async function scanOne(url, opts = {}) {
  if (!/^https?:/i.test(url)) url = "https://" + url;
  else if (/^http:/i.test(url)) url = url.replace(/^http:/i, "https:");
  // Crawl layer: Crawlee fetches the home page and the pages worth reading in one pass; the rules below read from that cache.
  let pageCache=new Map();
  let G = opts.get || get; let earlyWhy = "", crawledPages = [], firecrawlUsed = false, passes = 0, missingNote = [];
  if (!opts.get && opts.crawler !== false) {
    const cache=pageCache; const t0c = Date.now(); passes = 0;
    // Depth-based crawl with a completeness check: pass 1 is shallow, and if contact details or events are still missing, up to 2 deeper passes (hard caps, 35s total).
    const PASSES = [{ max: 8, maxDepth: 1 }, { max: 14, maxDepth: 2 }, { max: 20, maxDepth: 3 }];
    for (const ps of PASSES) {
      try { const c = await crawlSite(url, ps); for (const [k, v] of c) if (!cache.get(k)?.ok) cache.set(k, v); } catch {}
      passes++;
      const okp = [...new Set([...cache.values()].filter(v => v.ok))]; const f = { emails: 0, phones: 0, addresses: 0, events: 0 };
      for (const v of okp) { try { const x = extract(v.html, v.url, "home").found; for (const k of Object.keys(f)) f[k] += x[k].length; } catch {} }
      // Depth 1 early discard: if the home page alone clearly does not fit (auto-No, booth builder, or No keywords ahead by 3+), stop here.
      if (opts.earlyDiscard !== false && passes === 1) { const hp = cache.get(cacheKey(url)); if (hp?.ok) { const role = classifyRole([{url:hp.url,text:pageText(hp.html,6000)}]); if (role.organizer === false) { earlyWhy = role.reason; break; } } }
      const have = Object.values(f).filter(n => n > 0).length; missingNote = Object.entries(f).filter(([, n]) => !n).map(([k]) => k);
      if (have >= 4 || (have >= 3 && f.events > 0) || Date.now() - t0c > 20000) break;
    }
    // Optional Firecrawl second opinion when the home page came back nearly empty (JavaScript sites). Free-tier capped, see firecrawl.js.
    if (firecrawlOn()) { const h0 = cache.get(cacheKey(url)); if (!h0?.ok || pageText(h0.html, 3000).length < 400) { const fc = await firecrawlHtml(url); if (fc) { cache.set(cacheKey(url), fc); cache.set(cacheKey(fc.url), fc); firecrawlUsed = true; } } }
    crawledPages = [...new Set([...cache.values()].filter(v => v.ok).map(v => v.url))];
    G = async u => { const c = cache.get(cacheKey(u)); if (c?.ok) return c; const page=await get(u);if(page?.ok)cache.set(cacheKey(page.url||u),page);return page; };
  } else {
    const fetchPage=G;
    G=async u=>{const page=await fetchPage(u);if(page?.ok)pageCache.set(cacheKey(page.url||u),page);return page;};
  }
  const home = await G(url);
  if (!home.ok) return { url, status: "failed", error: home.code ? "HTTP " + home.code : home.err || "unreachable" };
  const h = extract(home.html, home.url, "home");
  const more = []; const texts = [pageText(home.html, 5500)];
  if (h.links.contact) more.push(G(h.links.contact).then(r => r.ok ? (texts.push(pageText(r.html, 3000)), extract(r.html, r.url, "contact")) : null));
  if (h.links.events && h.links.events !== h.links.contact) more.push(G(h.links.events).then(r => r.ok ? (texts.push(pageText(r.html, 4500)), extract(r.html, r.url, "events")) : null));
  const rest = (await Promise.all(more)).filter(Boolean);
  const trail = [home.url];
  if (opts.deep) {
    const probe = x => x.map(y => y.found);
    const missing = () => { const t = score({ emails: [h, ...rest].flatMap(x => x.found.emails), phones: [h, ...rest].flatMap(x => x.found.phones), addresses: [h, ...rest].flatMap(x => x.found.addresses), events: [h, ...rest].flatMap(x => x.found.events) }); return !t.email.v || !t.address.v || !t.phone.v; };
    if (missing()) {
      const used = [home.url, h.links.contact, h.links.events].filter(Boolean);
      let cand = collectLinks(home.html, home.url, used);
      if (cand.length < 3 && !opts.get) cand = [...cand, ...(await sitemapLinks(new URL(home.url).origin)).filter(u => !used.includes(u) && !cand.includes(u))];
      const extra = (await Promise.all((opts.links === false ? [] : cand).slice(0, 5).map(u => G(u).then(r => r.ok ? (texts.push(pageText(r.html, 2500)), trail.push(r.url), extract(r.html, r.url, /contact|reach|enquir/i.test(u) ? "contact" : "home")) : null).catch(() => null)))).filter(Boolean);
      rest.push(...extra);
      if (missing() && opts.pdf !== false) {
        for (const pu of collectPdfLinks(home.html, home.url)) { const tx = await pdfText(pu); if (tx.length > 150) { texts.push(tx.slice(0, 2500)); trail.push(pu); rest.push(extractFromPdfText(tx, pu)); } if (!missing()) break; }
      }
      if (missing() && opts.yt !== false) { for (const id of collectYoutubeIds(home.html)) { const y = await youtubeText(id); if (y && (y.desc || y.transcript)) { rest.push(extractFromPdfText(`${y.title}. ${y.desc} ${y.transcript}`.slice(0, 20000), "https://www.youtube.com/watch?v=" + id)); trail.push("youtube:" + id); for (const k of ["emails", "phones", "addresses", "events"]) { const l = rest[rest.length - 1].found[k]; for (const f of l) f.src = "youtube"; rest[rest.length - 1].found.events = []; } } if (!missing()) break; } }
      if (missing() && opts.img !== false) { const imgs = collectImageLinks(home.html, home.url); if (imgs.length) { const x = await imageContacts(imgs, new URL(home.url).hostname.replace(/^www\./, "")); if (x.found.emails.length + x.found.phones.length + x.found.addresses.length) { rest.push(x); trail.push("image"); } } }
    }
  }
  // Exhibitor/participant lists (whr-parity): follow exhibitor-list links, keep company names only.
  let exhibitors = [];
  if (opts.exhibitors !== false) {
    try {
      const links = collectExhibitorLinks(home.html, home.url);
      for (const u of links) {
        const r = await G(u); if (!r.ok) continue;
        const x = extractExhibitors(r.html, r.url);
        exhibitors = [...new Set([...exhibitors, ...x.exhibitors])].slice(0, 400);
        if (exhibitors.length >= 20) break;
      }
    } catch {}
  }
  const all = { emails: [], phones: [], addresses: [], events: [] };
  for (const x of [h, ...rest]) for (const k of Object.keys(all)) all[k].push(...x.found[k]);
  const s = score(all);
  const generic = /^(home|welcome|index|homepage|official website|main)$/i;
  const parts0 = h.title.split(/\s[|\-\u2013\u2014\u00bb]\s|\s\u00bb\s|\u00bb/).map(clean).filter(p => p && !generic.test(p));
  const short = parts0.filter(p => p.length <= 60).sort((a, b) => a.length - b.length);
  let name = clean(h.found.name?.v || h.site || short[0] || "");
  name = name.replace(/\b(header|menu|home page)\b/ig, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 70 || /^\d+$/.test(name) || name.length < 4 || /^(consulting|services|solutions|events?|exhibitions?|contact|about)$/i.test(name)) name = new URL(home.url).hostname.replace(/^www\./, "");
  const alltext = texts.join(" \n "); let ai = null, aiNote = "";
  const ar = opts.ai === false || earlyWhy ? { skipped: earlyWhy ? "early discard" : "off" } : await aiExtract(alltext, home.url);
  if (ar.data) { ai = verify(ar.data, alltext); aiNote = "ai"; } else aiNote = ar.skipped || "";
  if (ai) {
    // events: verified AI events replace noisy rule events; if both agree confidence is higher
    if (ai.events.length) { const rule = new Set(s.events.list.map(e => e.v.toLowerCase())); const list = ai.events.map(e => ({ ...e, src: rule.has(e.v.toLowerCase()) ? "ai+rule+page" : "ai+page" })); s.events = { list, c: Math.min(95, 78 + (list.some(e => e.date) ? 8 : 0) + (list.some(e => e.src === "ai+rule+page") ? 6 : 0)) }; }
    else if (s.events.list.length && ar.data) { s.events = { list: s.events.list.filter(e => e.src === "jsonld"), c: s.events.c }; if (!s.events.list.length) s.events = { list: [], c: 0 }; }
    if (!s.email.v && ai.email) s.email = { v: ai.email, c: 80, src: "ai+page" };
    else if (s.email.v && ai.email && s.email.v.toLowerCase() === ai.email.toLowerCase()) s.email = { ...s.email, c: Math.min(99, s.email.c + 3), src: s.email.src + "+ai" };
    if (!s.address.v && ai.address) s.address = { v: ai.address, c: 72, src: "ai+page" };
  }
  // ICP crawl: follow event-like links on the same site (max 5), read each page's events, never alter the main result.
  const pageEvents = [{ url: home.url, events: h.found.events }]; let fetched = { ok: 1, total: 1 };
  if (opts.qualCrawl !== false) {
    try {
      const host = new URL(home.url).hostname.replace(/^www\./, ""); const seenU = new Set(trail);
      const cand = crawledPages.filter(u => !seenU.has(u) && new URL(u).pathname.replace(/\/$/, "") !== new URL(home.url).pathname.replace(/\/$/, ""));
      if (!crawledPages.length) { const $h = cheerio.load(home.html); $h("a[href]").each((_, el) => { try { const u = new URL($h(el).attr("href"), home.url); u.hash = ""; if (/^https?:$/.test(u.protocol) && u.hostname.replace(/^www\./, "") === host && !/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4)$/i.test(u.pathname) && /event|exhibit|expo|contact|about/i.test(u.pathname) && !seenU.has(u.href) && !cand.includes(u.href)) cand.push(u.href); } catch {} }); }
      const got = await Promise.all(cand.slice(0, 11).map(u => G(u).catch(() => ({ ok: false }))));
      fetched.total += got.length;
      got.forEach((r, i) => { if (!r.ok) return; fetched.ok++; seenU.add(r.url); trail.push(r.url); try { pageEvents.push({ url: r.url, events: extract(r.html, r.url, "events").found.events }); } catch {} });
    } catch {}
  }
  const $m = cheerio.load(home.html); const meta = { title: clean(h.title).slice(0, 160), desc: clean(h.desc).slice(0, 300), header: clean($m("header, nav").first().text()).slice(0, 300), footer: clean($m("footer, [class*=footer]").last().text()).slice(0, 400), overview: clean(h.desc || pageText(home.html, 600)).slice(0, 320) };
  let qual = null; try { qual = qualify({ title: h.title, desc: h.desc, texts, html: home.html, url: home.url, pages: trail, events: s.events.list, pageEvents, meta, fetched, marked: MARKED, q: opts.q, lists: opts.lists }); } catch {}
  let cls = classify(name, h.desc, s.events.list.map(e => e.v));
  const rolePages=[...new Set(trail)].flatMap(pageUrl=>{
    if(!URL.canParse(pageUrl)||new URL(pageUrl).hostname.replace(/^www\./,"")!==new URL(home.url).hostname.replace(/^www\./,""))return [];
    const page=pageCache.get(cacheKey(pageUrl));
    if(!page?.ok)return [];
    const title=pageUrl===home.url?h.title:extract(page.html,page.url,"home").title;
    const description=pageUrl===home.url?h.desc:extract(page.html,page.url,"home").desc;
    return [{url:page.url,text:[title,description,pageText(page.html,12000)].join("\n")}];
  });
  const role = classifyRole(rolePages);
  cls = {...cls, org:role.organizer===true?"Yes":role.organizer===false?"No":"Maybe"};
  if(qual){qual.verdict=role.organizer===true?"Next stage":role.organizer===false?"No":"Needs review";qual.why=role.reason;}
  const have = [s.email.c, s.address.c, s.events.c, s.phone.c].filter(Boolean);
  const overall = have.length ? Math.round(have.reduce((a, b) => a + b, 0) / have.length) : 0;
  const completeness = have.length * 25;
  return { url: home.url, status: "ok", crawl: { passes, pages: crawledPages.length, missing: missingNote, early: earlyWhy, engine: firecrawlUsed ? "crawlee+firecrawl" : "crawlee" }, name, exhibitors, qual, org: cls.org, type: cls.type, description: h.desc.slice(0, 220), email: s.email, phone: s.phone, address: s.address, events: s.events, overall, completeness, scannedAt: new Date().toISOString(), ai: aiNote, pages: trail.length, assoc: /\bassociation\b/i.test(String(home.html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")) };
}
export { robotMatch, privIp };

