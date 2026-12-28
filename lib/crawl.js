// Crawl layer on Crawlee (Apache-2.0, free, runs in-process, no browser, no paid service).
// It fetches the home page plus the pages worth reading (contact, about, events, exhibitors) and hands raw HTML to the rules engine.
// Safety kept from the old fetcher: public addresses only (redirects checked hop by hop), robots.txt respected, small page and time limits.
import { CheerioCrawler, Configuration } from "@crawlee/cheerio";
import log from "@apify/log";
log.setLevel(log.LEVELS.OFF);
// Vercel functions have no `ps`; Crawlee then reads memory the way it does on Lambda.
if (process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE) process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE = "1024";
import { safeHost, robotsAllowed } from "./scrape.js";
const UA = "Mozilla/5.0 (compatible; WarpBayBot/1.0; +https://warpbay-organisers.vercel.app)";
const WANT = /contact|about|event|exhibit|expo|summit|conference|calendar|upcoming|show|congress|forum|participat|visitor|sponsor|service/i;
const key = u => { try { const x = new URL(u); x.hash = ""; return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "") + x.search).toLowerCase(); } catch { return String(u); } };
export const cacheKey = key;
// At most 3 site crawls at once per server process: 50 at once ran the test server out of memory.
let active = 0; const waiting = [];
const slot = async () => { if (active >= 3) await new Promise(r => waiting.push(r)); active++; };
const free = () => { active--; waiting.shift()?.(); };
export const upgradeHttps = u => { try { const x = new URL(u); if (x.protocol === "http:") x.protocol = "https:"; return x.href; } catch { return u; } };
export async function crawlSite(startUrl, o = {}) { await slot(); try { return await crawlSiteInner(upgradeHttps(startUrl), o); } finally { free(); } }
async function crawlSiteInner(startUrl, { max = 12, maxDepth = 2, timeoutMs = 25000 } = {}) {
  const pages = new Map(); let host = "";
  try { host = new URL(startUrl).hostname.replace(/^www\./, ""); } catch { return pages; }
  const crawler = new CheerioCrawler({
    maxRequestsPerCrawl: max, maxConcurrency: 4, maxRequestRetries: 1, requestHandlerTimeoutSecs: 20, navigationTimeoutSecs: 15,
    ignoreHttpErrorStatusCodes: Array.from({ length: 300 }, (_, i) => 300 + i), additionalMimeTypes: ["text/html"], ignoreSslErrors: true,
    preNavigationHooks: [async (ctx, got) => { const u = ctx.request.url; got.followRedirect = false; got.headers = { ...(got.headers || {}), "user-agent": UA, "accept-language": "en" };
      if (!(await safeHost(u)) || !(await robotsAllowed(u))) { ctx.request.userData = { ...ctx.request.userData, blocked: true }; throw new Error("blocked"); }
    }],
    async requestHandler({ request, response, body, $, addRequests }) {
      const ud = request.userData || {}; if (ud.blocked) return;
      const st = response?.statusCode || 0;
      if (st >= 300 && st < 400 && response.headers?.location) { const loc = new URL(response.headers.location, request.url).href; if ((ud.hops || 0) < 4) { pages.set(key(request.url), { ok: false, redirect: loc }); await addRequests([{ url: loc, userData: { hops: (ud.hops || 0) + 1, depth: ud.depth || 0, from: request.url } }]); } return; }
      if (st >= 400 || st === 0) { pages.set(key(request.url), { ok: false, code: st, url: request.url, html: "", err: "HTTP " + st }); return; }
      const html = String(body).slice(0, 600000); const rec = { ok: true, code: st, url: request.loadedUrl || request.url, html };
      pages.set(key(request.url), rec); pages.set(key(rec.url), rec); if (ud.from) pages.set(key(ud.from), rec);
      // Every same-site anchor tag is a page. Event-like links go first, then the rest, down to depth 2 and the page cap.
      if ((ud.depth || 0) < maxDepth && pages.size < max) {
        const seen = new Set(); const hi = [], lo = [];
        $("a[href]").each((_, el) => { try { const u = new URL($(el).attr("href"), rec.url); u.hash = ""; if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) return; if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|css|js|ico|xml)$/i.test(u.pathname)) return; if (/(login|logout|cart|checkout|wp-admin|wp-json|feed|tel:|mailto:)/i.test(u.href)) return; if (u.protocol === "http:") u.protocol = "https:"; const k = key(u.href); if (seen.has(k) || pages.has(k)) return; seen.add(k); (WANT.test(u.pathname + " " + $(el).text()) ? hi : lo).push(u.href); } catch {} });
        const room = Math.max(0, max - pages.size);
        await addRequests([...hi, ...lo].slice(0, Math.min(room, (ud.depth || 0) === 0 ? max - 1 : 8)).map(u => ({ url: u, userData: { depth: (ud.depth || 0) + 1 } })));
      }
    },
    failedRequestHandler({ request }, error) { if (process.env.VERCEL) console.error("crawl-fail", request.url, String(error?.message || error).slice(0, 200)); pages.set(key(request.url), { ok: false, code: 0, url: request.url, html: "", err: "unreachable" }); },
  }, new Configuration({ persistStorage: false }));
  await Promise.race([crawler.run([{ url: startUrl, userData: { depth: 0 } }]), new Promise(r => setTimeout(r, timeoutMs))]);
  try { await crawler.teardown?.(); } catch {}
  try { await crawler.requestQueue?.drop(); } catch {}
  return pages;
}
