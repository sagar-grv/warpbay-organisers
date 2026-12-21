// HTTP-first screening crawler. All page requests use the existing robots and SSRF checks.
import * as cheerio from "cheerio";
import { get } from "./scrape.js";
import { openBrowser, renderGet } from "./render.js";
import { createHash } from "node:crypto";
const relevant = /\b(about|contact|events?|exhibitions?|expo|summit|conference|upcoming|calendar|trade[- ]show|services|our work)\b/i;
const skip = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|css|js|ico|xml)$/i;
const social = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|google|whatsapp|tiktok)\.com$|(^|\.)(youtu\.be|wa\.me|t\.me)$/i;
const bare = u => new URL(u).hostname.replace(/^www\./,"");
const pools = new Map();
async function limited(url, fetchPage) {
  const host = bare(url);
  const prev = pools.get(host) || Promise.resolve();
  let release;
  const point = new Promise(r => {release=r;});
  pools.set(host,point);
  await prev;
  try { return await fetchPage(url,12000); } finally {
    await new Promise(r=>setTimeout(r,100));
    release(); if (pools.get(host)===point) pools.delete(host);
  }
}
let browser;
async function render(url) {
  if (!browser) browser = openBrowser().catch(e=>{browser=undefined;throw e;});
  const b = await browser;
  if (!b.connected) {browser=undefined;return render(url);}
  return renderGet(b)(url);
}
export async function closeScreenBrowser() { if (browser) await (await browser).close().catch(()=>{}); browser=undefined; }
function links(page) {
  const $=cheerio.load(page.html || "");
  const out=[];
  $("a[href]").each((_,el)=>{
    try {
      const u=new URL($(el).attr("href"),page.url); u.hash="";
      if (!/^https?:$/.test(u.protocol) || u.username || u.password || skip.test(u.pathname) || /\b(login|logout|cart|checkout)\b/i.test(u.pathname)) return;
      out.push({url:u.href,label:$(el).text().trim(),host:bare(u)});
    } catch {}
  });
  return out;
}
const unique = xs => [...new Set(xs)];
export async function screenCrawl(input,{depth=1,renderEnabled=true,fetchPage=get,renderPage=render}={}) {
  const records=[];
  const origin=new URL(input).origin + "/";
  const fetchOne=async(url,external=false)=>{
    let record;
    try { record=await limited(url,fetchPage); } catch(e) {record={ok:false,url,code:0,err:String(e.message).slice(0,100)};}
    const out={...record,url:record.url || url,external,fetchedAt:new Date().toISOString()};
    if (!out.ok) {
      out.err ||= "HTTP " + out.code;
      out.errorCategory=out.code>=400?"http":/robots/i.test(out.err)?"robots":/timeout|abort/i.test(out.err)?"timeout":/dns|unresolved|ENOTFOUND/i.test(out.err)?"dns":/blocked/i.test(out.err)?"blocked":/certificate|TLS|SSL/i.test(out.err)?"tls":/content type/i.test(out.err)?"unsupported_content":"network";
    }
    records.push(out);
    return out;
  };
  let home=await fetchOne(origin);
  // Do not try browser rendering to evade a denied or blocked HTTP request.
  let rendered=false;
  if (home.ok && renderEnabled && cheerio.load(home.html || "")("body").text().trim().length<150) {
    try {
      const dynamic=await renderPage(home.url);
      if (dynamic?.ok && bare(dynamic.url)===bare(home.url) && cheerio.load(dynamic.html || "")("body").text().trim().length>150) {
        home={...home,...dynamic,external:false};records[0]=home;rendered=true;
      }
    } catch {}
  }
  if (!home.ok) return {pages:records,rendered};
  const host=bare(home.url);
  if (depth>=2) {
    const internal=unique(links(home).filter(l=>l.host===host && relevant.test(l.label+" "+new URL(l.url).pathname.replace(/[-_/]/g," "))).map(l=>l.url)).filter(u=>u!==home.url).slice(0,7);
    for(let index=0;index<internal.length;index+=3) await Promise.all(internal.slice(index,index+3).map(u=>fetchOne(u)));
    // Redirects to third parties never contribute evidence to the subject.
    records.forEach(p=>{if(p.ok && bare(p.url)!==host)p.external=true;});
  }
  if (depth===3) {
    const outside=unique(records.filter(p=>p.ok && !p.external).flatMap(p=>links(p).filter(l=>l.host!==host && !social.test(l.host)).map(l=>new URL(l.url).origin+"/"))).slice(0,6);
    for(let index=0;index<outside.length;index+=3) await Promise.all(outside.slice(index,index+3).map(u=>fetchOne(u,true)));
  }
  const hashes=new Set();
  return {rendered,pages:records.filter(p=>{
    if(!p.ok)return true;
    const hash=createHash("sha256").update(String(p.html||"")).digest("hex")+"|"+p.external;
    if(hashes.has(hash))return false;hashes.add(hash);return true;
  })};
}
