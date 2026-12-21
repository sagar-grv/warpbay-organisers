// HTTP-first screening crawler. All page requests use the existing robots and SSRF checks.
import * as cheerio from "cheerio";
import { get } from "./scrape.js";
import { openBrowser, renderGet } from "./render.js";
import { createHash } from "node:crypto";
const relevant = /\b(about|contact|events?|exhibitions?|expo|summit|conference|upcoming|calendar|trade[- ]show|services|our work|portfolio|what we do|who we are|our shows|our brands)\b/i;
const events = /\b(events?|exhibitions?|expo|summit|conference|upcoming|calendar|trade[- ]show|shows?)\b/i;
const groups = [/\b(about|who we are|company|profile)\b/i,/\b(contact|reach|connect)\b/i,events,/\b(portfolio|our work|our brands|services|expertise|what we do)\b/i];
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
let browser, renderActive=0;
const renderWaiting=[];
async function render(url) {
  if (renderActive>=2) await new Promise(resolve=>renderWaiting.push(resolve));
  else renderActive++;
  try {
    if (!browser) browser = openBrowser().catch(e=>{browser=undefined;throw e;});
    const b = await browser;
    if (!b.connected) {browser=undefined;return null;}
    return await renderGet(b)(url);
  } finally {
    if(renderWaiting.length)renderWaiting.shift()();else renderActive--;
  }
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
function textLength(html) {
  const $=cheerio.load(html||"");$("script,style,noscript,svg,iframe").remove();
  return $("body").text().replace(/\s+/g," ").trim().length;
}
function pageKey(url) { const u=new URL(url);u.hash="";u.searchParams.delete("utm_source");u.searchParams.delete("utm_medium");u.searchParams.delete("utm_campaign");return bare(url)+u.pathname.replace(/\/$/,"")+u.search; }
function relevantLinks(page,host) {
  return links(page).filter(l=>l.host===host).map(l=>({...l,descriptor:l.label+" "+new URL(l.url).pathname.replace(/[-_/]/g," ")})).filter(l=>relevant.test(l.descriptor));
}
function chooseLinks(candidates,seen,max) {
  const picked=[];
  const take=l=>{const key=pageKey(l.url);if(seen.has(key)||picked.length>=max)return;seen.add(key);picked.push(l.url);};
  for(const group of groups){const best=candidates.find(l=>group.test(l.descriptor)&&!seen.has(pageKey(l.url)));if(best)take(best);}
  for(const l of candidates)take(l);
  return picked;
}
function retryableHome(record) {return ["dns","network","timeout","tls"].includes(record.errorCategory)||[404,410,500,502,503,504].includes(record.code);}
function alternateOrigins(origin,errorCategory) {
  const u=new URL(origin), other=new URL(origin);other.hostname=u.hostname.startsWith("www.")?u.hostname.slice(4):"www."+u.hostname;
  const variants=[other.href];
  if(errorCategory!=="dns") {const protocol=u.protocol==="https:"?"http:":"https:";u.protocol=protocol;other.protocol=protocol;variants.push(u.href,other.href);}
  return variants;
}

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
  if (!home.ok && retryableHome(home)) {
    const alternatives=alternateOrigins(origin,home.errorCategory);
    for(const candidate of alternatives){
      const attempt=await fetchOne(candidate);
      if(attempt.ok){home=attempt;break;}
      if(["blocked","robots"].includes(attempt.errorCategory)||[401,403,429].includes(attempt.code))break;
    }
  }
  // Do not try browser rendering to evade a denied or blocked HTTP request.
  let rendered=false;
  if (home.ok && renderEnabled && textLength(home.html)<150) {
    try {
      const dynamic=await renderPage(home.url);
      if (dynamic?.ok && bare(dynamic.url)===bare(home.url) && textLength(dynamic.html)>textLength(home.html)) {
        const index=records.indexOf(home);home={...home,...dynamic,external:false};records[index]=home;rendered=true;
      }
    } catch {}
  }
  if (!home.ok) return {pages:records,rendered};
  const host=bare(origin);
  if(bare(home.url)!==host){home.external=true;return {pages:records,rendered};}
  if (depth>=2) {
    const seen=new Set([pageKey(home.url)]);
    const candidates=relevantLinks(home,host);
    const internal=chooseLinks(candidates,seen,5);
    for(let index=0;index<internal.length;index+=2) await Promise.all(internal.slice(index,index+2).map(u=>fetchOne(u)));
    const eventDetails=records.filter(p=>p.ok&&!p.external&&bare(p.url)===host&&events.test(new URL(p.url).pathname)).flatMap(p=>relevantLinks(p,host)).filter(l=>events.test(l.descriptor));
    for(const url of chooseLinks(eventDetails,seen,Math.max(0,7-internal.length))) await fetchOne(url);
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
