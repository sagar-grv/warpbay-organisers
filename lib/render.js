// Headless Chrome fallback for sites that need JavaScript. Free: runs inside the Vercel function. Respects robots.txt.
import { existsSync } from "node:fs";
import { robotsAllowed, safeHost } from "./scrape.js";
const PACK = "https://github.com/Sparticuz/chromium/releases/download/v158.0.0/chromium-v158.0.0-pack.x64.tar";
export async function openBrowser() {
  const puppeteer = (await import("puppeteer-core")).default;
  const local = process.env.LOCAL_CHROME || (process.platform === "win32" && ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync));
  if (local) return puppeteer.launch({ executablePath: local, headless: true });
  const chromium = (await import("@sparticuz/chromium-min")).default;
  return puppeteer.launch({ args: await puppeteer.defaultArgs({ args: await chromium.args, headless: "shell" }), executablePath: await chromium.executablePath(PACK), headless: "shell" });
}
export const renderGet = browser => async (url, ms = 15000) => {
  if (!(await robotsAllowed(url))) return { ok: false, code: 0, url, html: "", err: "robots.txt disallows" };
  const context = await browser.createBrowserContext(); const p = await context.newPage();
  try {
    await p.setUserAgent("Mozilla/5.0 (compatible; WarpBayOrganiserScanner/1.0)");
    await p.setRequestInterception(true);
    p.on("request", async q => { try { if (["image", "media", "font", "stylesheet"].includes(q.resourceType())) return q.abort(); if (!/^https?:/i.test(q.url()) || !(await safeHost(q.url())) || (q.isNavigationRequest() && !(await robotsAllowed(q.url())))) return q.abort(); return q.continue(); } catch { try { q.abort(); } catch {} } });
    const r = await p.goto(url, { waitUntil: "domcontentloaded", timeout: ms });
    await p.waitForFunction(() => document.body?.innerText?.trim().length >= 150, {timeout:10000}).catch(()=>{});
    const st = r?.status() || 0; const html = st < 400 ? (await p.content()).slice(0, 1500000) : "";
    return { ok: st > 0 && st < 400, code: st, url: p.url(), html };
  } catch (e) { return { ok: false, code: 0, url, html: "", err: String(e.name === "TimeoutError" ? "timeout" : e.message).slice(0, 40) }; }
  finally { await context.close().catch(() => {}); }
};

