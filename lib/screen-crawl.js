// HTTP-first screening crawler. All page requests use the existing robots and SSRF checks.
import * as cheerio from "cheerio";
import { get,getSitemap } from "./scrape.js";
import { openBrowser, renderGet } from "./render.js";
import {renderBloodPage} from "./blood-renderer.js";
import {renderingProfile,acceptBloodEvidence} from "./render-selection.js";
import { createHash } from "node:crypto";
// These labels guide discovery only. Ownership is evaluated on retrieved pages.
const eventAction=/\b(?:upcoming events?|events?|get your pass|register now|visit website|book your pass|event calendar|book your spot)\b/i;
const registration=/\b(?:get your pass|register now|book your pass|book your spot)\b/i;
const relevant = /\b(about|contact|reach us|connect with us|get in touch|enquir(?:y|ies)|inquir(?:y|ies)|office locations?|case studies|projects?|our experience|events?|exhibitions?|expo|summit|conference|upcoming|calendar|trade[- ]show|services|our work|portfolio|what we do|who we are|our shows|our brands|organi[sz]ers?|organising committee|exhibit|visit|programme|agenda|trade fairs)\b/i;
const events = /\b(events?|exhibitions?|expo|summit|conference|upcoming|calendar|trade[- ]show|shows?)\b/i;
const groups = [/\b(contact(?: us)?|reach us|get in touch|connect with us|enquir(?:y|ies)|inquir(?:y|ies)|office locations?)\b/i,/\b(about(?: us)?|who we are|company profile)\b/i,/\b(organi[sz]ers?|organising committee|about|who we are|company|profile)\b/i,events,registration,/\b(portfolio|our work|our brands|services|expertise|what we do)\b/i];
const skip = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|css|js|ico|xml)$/i;
const social = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|google|whatsapp|tiktok)\.com$|(^|\.)(youtu\.be|wa\.me|t\.me)$/i;
const bare = u => new URL(u).hostname.replace(/^www\./,"");
const pools = new Map();
async function limited(url, fetchPage,ms=12000) {
  const host = bare(url);
  const prev = pools.get(host) || Promise.resolve();
  let release;
  const point = new Promise(r => {release=r;});
  pools.set(host,point);
  await prev;
  try { return await fetchPage(url,ms); } finally {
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
      const anchor=$(el),card=anchor.closest("article,[class*=event-card],[class*=event-item],[class*=portfolio-item],[class*=exhibition-item]");
      const context=card.length?card.text().replace(/\s+/g," ").trim().slice(0,300):"";
      out.push({url:u.href,label:anchor.text().trim()||anchor.attr("aria-label")||anchor.find("img").first().attr("alt")||anchor.attr("title")||"",context,host:bare(u)});
    } catch {}
  });
  return out;
}
const unique = xs => [...new Set(xs)];
function textLength(html) {
  const $=cheerio.load(html||"");$("script,style,noscript,svg,iframe").remove();
  return $("body").text().replace(/\s+/g," ").trim().length;
}
function pageKey(url) { const u=new URL(url);u.hash="";for(const key of [...u.searchParams.keys()])if(/^(utm_|fbclid$|gclid$)/i.test(key))u.searchParams.delete(key);return bare(url)+u.pathname.replace(/\/$/,"")+u.search; }
function relevantLinks(page,host) {
  return links(page).filter(l=>l.host===host).map(l=>({...l,descriptor:l.label.replace(/\s+/g," ")+" "+new URL(l.url).pathname.replace(/[-_/]/g," ")+" "+(l.context||"")})).filter(l=>relevant.test(l.descriptor)||eventAction.test(l.descriptor)).sort((a,b)=>Number(eventAction.test(b.label))-Number(eventAction.test(a.label)));
}
const contactLink=/\b(?:contact(?: us)?|reach us|get in touch|connect with us|enquir(?:y|ies)|inquir(?:y|ies)|office locations?)\b/i;
function chooseLinks(candidates,seen,max) {
  const picked=[];
  candidates=[...candidates].sort((a,b)=>Number(contactLink.test(b.label+" "+new URL(b.url).pathname.replace(/[-_/]/g," ")))-Number(contactLink.test(a.label+" "+new URL(a.url).pathname.replace(/[-_/]/g," "))));
  const take=l=>{const key=pageKey(l.url);if(seen.has(key)||picked.length>=max)return;seen.add(key);picked.push(l.url);};
  for(const group of groups){const best=candidates.find(l=>group.test(l.descriptor)&&!seen.has(pageKey(l.url)));if(best)take(best);}
  for(const l of candidates)take(l);
  return picked;
}
function retryableHome(record) {return ["dns","network","timeout","tls"].includes(record.errorCategory)||[404,410,408,500,502,503,504,520,521,522,524].includes(record.code);}
function transientHome(record) {return ["network","timeout"].includes(record.errorCategory)||[408,500,502,503,504,520,521,522,524].includes(record.code);}
function alternateOrigins(origin,errorCategory) {
  const u=new URL(origin), other=new URL(origin);other.hostname=u.hostname.startsWith("www.")?u.hostname.slice(4):"www."+u.hostname;
  const alias=other.href;
  if(errorCategory==="dns")return [alias];
  const protocol=u.protocol==="https:"?"http:":"https:";u.protocol=protocol;other.protocol=protocol;
  return errorCategory==="tls"?[u.href,alias,other.href]:[alias,u.href,other.href];
}

async function readPage(url,fetchPage,external=false,ms=12000){
    let record;
    try { record=await limited(url,fetchPage,ms); } catch(e) {record={ok:false,url,code:0,err:String(e.message).slice(0,100)};}
    const out={...record,url:record.url || url,external,fetchedAt:new Date().toISOString()};
    if (!out.ok) {
      out.err ||= "HTTP " + out.code;
      out.errorCategory=out.code>=400?"http":/robots/i.test(out.err)?"robots":/timeout|abort/i.test(out.err)?"timeout":/dns|unresolved|ENOTFOUND/i.test(out.err)?"dns":/blocked/i.test(out.err)?"blocked":/certificate|TLS|SSL|CERT_|ERR_SSL/i.test(out.err)?"tls":/content type/i.test(out.err)?"unsupported_content":"network";
    }
    return out;
}

export async function screenCrawl(input,{depth=1,renderEnabled=true,fetchPage=get,renderPage=render,bloodPage=fetchPage===get&&renderPage===render?renderBloodPage:null,sitemapReader=fetchPage===get?getSitemap:null}={}) {
  const records=[];
  const origin=new URL(input).origin + "/",host=bare(origin);
  const fetchOne=async(url,external=false,ms=12000)=>{
    const out=await readPage(url,fetchPage,external,ms);if(out.ok&&bare(out.url)!==host)out.external=true;records.push(out);return out;
  };
  const homeDeadline=Date.now()+35000;
  let home=await fetchOne(origin);
  if (!home.ok && retryableHome(home)) {
    // Retry only transient failures against the same origin once. This helps
    // with short connection resets and overloaded servers without changing
    // behavior for DNS misses or access restrictions.
    if(transientHome(home)&&Date.now()+2500<homeDeadline){
      await new Promise(resolve=>setTimeout(resolve,250));
      const retry=await fetchOne(origin,false,Math.min(8000,homeDeadline-Date.now()));
      if(retry.ok)home=retry;
    }
  }
  if (!home.ok && retryableHome(home)) {
    const alternatives=alternateOrigins(origin,home.errorCategory);
    let timeouts=home.errorCategory==="timeout"?1:0;
    for(const candidate of alternatives){
      if(Date.now()+2000>homeDeadline)break;
      const attempt=await fetchOne(candidate,false,Math.min(8000,homeDeadline-Date.now()));
      if(attempt.ok){home=attempt;break;}
      if(["blocked","robots"].includes(attempt.errorCategory)||[401,403,429].includes(attempt.code))break;
      if(attempt.errorCategory==="timeout"&&++timeouts>=2)break;
    }
  }
  // If the person supplied a particular public page, retain it alongside the
  // homepage. It can establish the event's role when the root URL is broken.
  const inputPage=new URL(input);inputPage.hash="";inputPage.search="";
  if(depth>=2&&inputPage.pathname!=="/"&&Date.now()<homeDeadline+8000){
    const direct=await fetchOne(inputPage.href,false,8000);
    if(direct.ok&&bare(direct.url)===host&&(!home.ok||home.external))home=direct;
  }
  // A missing homepage can still have an advertised public sitemap or about
  // page. This does not try alternative routes to circumvent access denial.
  if(depth>=2&&!home.ok&&records.some(p=>[404,410,500,502,503,504,520,521,522,524].includes(p.code))&&!records.some(p=>[401,403,429].includes(p.code)||p.errorCategory==="robots"||p.errorCategory==="blocked")){
    const seen=new Set(records.map(p=>pageKey(p.url))),deadline=Date.now()+16000;
    const advertised=await sitemapLinks(origin,host,sitemapReader,seen,deadline);
    const routes=advertised.length?advertised.slice(0,3).map(link=>link.url):records.some(p=>p.code===404)?[new URL('/about',origin).href,new URL('/events',origin).href]:[];
    for(const candidate of routes){if(Date.now()>deadline||seen.has(pageKey(candidate)))continue;const page=await fetchOne(candidate,false,Math.min(6000,Math.max(1000,deadline-Date.now())));if(page.ok&&bare(page.url)===host){home=page;break;}}
  }
  // HTTP is always first, and an external redirect/denial never reaches
  // either renderer. Blood only sees the already approved same-host HTML,
  // not an arbitrary URL request, credentials, or live browser navigation.
  let rendered=false,renderEngine=null;
  if (home.ok && !home.external && bare(home.url)===host && renderEnabled) {
    const profile=renderingProfile(home.html);
    const replace=dynamic=>{
      const index=records.indexOf(home);home={...home,...dynamic,external:false};records[index]=home;rendered=true;renderEngine=dynamic.renderEngine||"chromium";
    };
    if(bloodPage&&profile.eligible){
      try{
        const dynamic=await bloodPage(home);
        if(acceptBloodEvidence(home,dynamic))replace(dynamic);
      }catch{}
    }
    // Only use the existing secured online fallback where it was already
    // warranted. Additional dense-shell Blood attempts never add live requests.
    if(!rendered&&((profile.old&&!profile.staticOnly)||profile.length<500)){
      try{
        const dynamic=await renderPage(home.url);
        if(dynamic?.ok&&bare(dynamic.url)===bare(home.url)&&textLength(dynamic.html)>textLength(home.html))replace(dynamic);
      }catch{}
    }
  }
  // Blocked/thin home (403/429/5xx or JS shell): one real-browser render of
  // the same URL (robots still enforced inside renderGet). Many organiser
  // sites bot-wall plain HTTP but serve a browser; without this they rank
  // Not checked 5 despite being reachable.
  if (!rendered && bare(home.url) === host && (!home.ok || textLength(home.html) < 400) && renderEnabled && !["robots","dns","blocked"].includes(home.errorCategory) && ![401,403,404,429].includes(home.code)) {
    try {
      const dynamic = await renderPage(new URL(input).origin + "/");
      if (dynamic?.ok && textLength(dynamic.html) > 400) {
        const index = records.indexOf(home);
        home = { ...home, ...dynamic, external: bare(dynamic.url) !== host };
        if (index >= 0) records[index] = home; else records.push(home);
        rendered = true; renderEngine = dynamic.renderEngine || "chromium";
      }
    } catch {}
  }
  // 503 maintenance page with real content (title/contacts) is evidence,
  // not a dead site: accept it so extraction can score the business.
  if (!home.ok && [502,503].includes(home.code) && textLength(home.html) > 250) { home.ok = true; delete home.err; delete home.errorCategory; home.maintenance = true; }
  if (!home.ok) return {pages:records,rendered,renderEngine};
  if(bare(home.url)!==host){
    // Same-brand redirect (cems-global.com -> cems.global): the target IS the
    // submitted business; crawl it as own. Unrelated redirect (parked/for
    // sale) stays external and ranks low.
    const stem = h => h.replace(/^www\./,"").split(".")[0].replace(/[^a-z0-9]/g,"");
    const a = stem(host), b = stem(bare(home.url));
    const sameBrand = a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
    if (!sameBrand) { home.external=true; return {pages:records,rendered,renderEngine}; }
    home.external = false; home.redirectedFrom = input;
  }
  if (depth>=2) {
    const seen=new Set(records.map(page=>pageKey(page.url)));
    const crawlHost=bare(home.url); const candidates=records.filter(page=>page.ok&&bare(page.url)===crawlHost).flatMap(page=>relevantLinks(page,crawlHost));
    const internal=chooseLinks(candidates,seen,5);
    for(let index=0;index<internal.length;index+=2) await Promise.all(internal.slice(index,index+2).map(u=>fetchOne(u)));
    const eventDetails=records.filter(p=>p.ok&&!p.external&&bare(p.url)===crawlHost).flatMap(p=>relevantLinks(p,crawlHost)).filter(l=>contactLink.test(l.label+" "+new URL(l.url).pathname.replace(/[-_/]/g," "))||events.test(l.descriptor)||eventAction.test(l.descriptor));
    for(const url of chooseLinks(eventDetails,seen,Math.max(0,7-internal.length))) await fetchOne(url);
    // Published legal notices often identify the business behind a product brand.
    const legal=links(home).find(l=>l.host===crawlHost&&/^\/(?:terms-of-service|terms-and-conditions|legal-notice|imprint|impressum)\/?$/i.test(new URL(l.url).pathname)&&!seen.has(pageKey(l.url)));
    if(legal)await fetchOne(legal.url);
    // Redirects to third parties never contribute evidence to the subject.
    records.forEach(p=>{if(p.ok && bare(p.url)!==crawlHost)p.external=true;});
  }
  if (depth===3) {
    const outside=unique(records.filter(p=>p.ok && !p.external).flatMap(p=>links(p).filter(l=>l.host!==host && !social.test(l.host)).map(l=>new URL(l.url).origin+"/"))).slice(0,6);
    for(let index=0;index<outside.length;index+=3) await Promise.all(outside.slice(index,index+3).map(u=>fetchOne(u,true)));
  }
  const hashes=new Set();
  return {rendered,renderEngine,pages:records.filter(p=>{
    if(!p.ok)return true;
    const hash=createHash("sha256").update(String(p.html||"")).digest("hex")+"|"+p.external;
    if(hashes.has(hash))return false;hashes.add(hash);return true;
  })};
}

const ownershipPath=/\b(organi[sz]ers?|organising committee|who we are|about us|about organizer|about organiser|event portfolio|our events|our exhibitions|our conferences|flagship events|our shows|confex|awards|conclave|congress|forum|secretariat|post[- ]event reports?|events by brand)\b/i;
const eventPath=/\b(exhibitions?|expo|summit|conference|congress|conclave|confex|forum|awards|trade[- ]?shows?|trade fairs?|events?|exhibit|visit|sponsor|registration|programme|agenda|gallery)\b/i;
function priority(link) {
  const path=new URL(link.url).pathname.replace(/[-_/]/g," "),description=link.label+" "+path;
  if(ownershipPath.test(description))return 100;
  if(contactLink.test(description))return 85;
  if(link.context&&eventPath.test(link.context)&&/\b20\d{2}\b|\b\d{1,2}(?:st|nd|rd|th) edition\b/i.test(link.context))return 95;
  if(eventPath.test(path)&&/\b20\d{2}\b/.test(description))return 90;
  if(eventPath.test(path)&&new URL(link.url).pathname.split('/').filter(Boolean).length>1)return 80;
  if(eventAction.test(description))return 75;
  if(eventPath.test(description))return 65;
  return 0;
}
function extraLinks(records,host,seen) {
  const candidates=records.flatMap(page=>links(page)).filter(link=>link.host===host&&!seen.has(pageKey(link.url))&&priority(link)>0);
  return [...new Map(candidates.sort((a,b)=>priority(b)-priority(a)).map(link=>[pageKey(link.url),link])).values()];
}
async function sitemapLinks(origin,host,sitemapReader,seen,deadline) {
  if(!sitemapReader||Date.now()+6000>deadline)return [];
  let result=await sitemapReader(new URL('/sitemap.xml',origin).href,Math.min(5500,deadline-Date.now()));
  if(!result||bare(result.url)!==host)return [];
  let $=cheerio.load(result.xml,{xmlMode:true});
  const index=$('sitemap loc').toArray().map(e=>$(e).text().trim()).filter(url=>URL.canParse(url)&&bare(url)===host&&/^https?:$/.test(new URL(url).protocol));
  if(index.length&&Date.now()+6000<deadline){
    const best=index.find(url=>/events?|exhibitions?|conference|page-sitemap/i.test(url))||index[0];
    result=await sitemapReader(best,Math.min(5500,deadline-Date.now()));
    if(!result||bare(result.url)!==host)return [];
    $=cheerio.load(result.xml,{xmlMode:true});
  }
  return $('url loc').toArray().map(e=>$(e).text().trim()).filter(url=>URL.canParse(url)&&bare(url)===host&&/^https?:$/.test(new URL(url).protocol)&&!skip.test(new URL(url).pathname)&&!seen.has(pageKey(url))).map(url=>({url,label:'',host})).filter(link=>priority(link)>0).sort((a,b)=>priority(b)-priority(a));
}
// Recover hidden ownership evidence only on the original site's internal pages.
// The earlier crawl is reused, and every additional fetch is bounded by count and time.
export async function expandInternalCrawl(input,priorPages,{fetchPage=get,sitemapReader=fetchPage===get?getSitemap:null,deadline=Date.now()+55000,maxPages=8}={}) {
  const host=bare(input),own=priorPages.filter(p=>p.ok&&!p.external&&bare(p.url)===host);
  if(!own.length)return [];
  const records=[],seen=new Set(priorPages.map(page=>pageKey(page.url))),thinHashes=new Map();
  const origin=new URL(own[0].url).origin;
  let candidates=extraLinks(own,host,seen);
  let lookedAtSitemap=false;
  if(candidates.length<2){candidates.push(...await sitemapLinks(origin,host,sitemapReader,seen,deadline));lookedAtSitemap=true;}
  for(let i=0;i<maxPages&&Date.now()+1000<deadline;i++){
    if(!lookedAtSitemap&&i>=3){candidates.push(...await sitemapLinks(origin,host,sitemapReader,seen,deadline));candidates.sort((a,b)=>priority(b)-priority(a));lookedAtSitemap=true;}
    const next=candidates.find(link=>!seen.has(pageKey(link.url)));if(!next)break;
    seen.add(pageKey(next.url));
    const page=await readPage(next.url,fetchPage,false,Math.min(7500,Math.max(1000,deadline-Date.now())));
    if(page.ok){const h=createHash("sha256").update(String(page.html||"")).digest("hex");thinHashes.set(h,(thinHashes.get(h)||0)+1);if(String(page.html||"").length<2000&&thinHashes.get(h)>=2)break;}
    if(page.ok&&bare(page.url)!==host)page.external=true;
    records.push(page);
    if(page.ok&&!page.external){seen.add(pageKey(page.url));candidates.push(...extraLinks([page],host,seen));candidates.sort((a,b)=>priority(b)-priority(a));}
  }
  return records;
}

