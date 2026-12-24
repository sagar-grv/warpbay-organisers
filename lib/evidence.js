// Evidence from a website is untrusted text. Extract only facts with a source.
import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { rootDomain, eventTiming } from "./qualify.js";
import {directoryPositioning,eventBelongsToSite,participantOnlyPage} from "./organiser-evidence.js";
const clean = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
const norm = x => clean(x).toLowerCase().replace(/[^a-z0-9]/g, "");
const types = n => [].concat(n["@type"] || []);
const isOrg = n => types(n).some(t => /Organization|LocalBusiness|Corporation/i.test(t));
const isEvent = n => types(n).some(t => /Event(?:Series)?$/i.test(t));
export const eventCategory = title => {
  const categories = [];
  for (const [label, pattern] of [["Conference", /\bconference\b/i], ["Summit", /\bsummit\b/i], ["B2B Exhibition", /\bb2b exhibition\b/i], ["Exhibition", /\bexhibition\b/i], ["Trade Show", /\btrade[- ]shows?\b/i], ["Expo", /\bexpo\b/i], ["Awards Event", /\bawards?\b/i]]) {
    if (pattern.test(title)) categories.push(label);
  }
  return categories.length ? categories : ["Other"];
};
function ldNodes($) {
  const nodes = [];
  function visit(n) {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (n["@type"]) nodes.push(n);
    for (const k of ["@graph", "mainEntity", "itemListElement", "item", "subjectOf", "event", "subEvent"]) visit(n[k]);
  }
  $('script[type="application/ld+json"]').each((_, el) => { try { visit(JSON.parse($(el).text())); } catch {} });
  return nodes;
}
function microdataNodes($) {
  const nodes=[];
  const value=(scope,key)=>{const item=scope.find(`[itemprop="${key}"]`).first();return clean(item.attr("content")||item.attr("datetime")||item.attr("href")||item.text());};
  const type=scope=>String(scope.attr("itemtype")||"").split("/").pop();
  $("[itemscope][itemtype]").each((_,element)=>{
    const scope=$(element),kind=type(scope);
    if(/^(?:Organization|LocalBusiness|Corporation)$/i.test(kind)){
      nodes.push({"@type":kind,name:value(scope,"name"),url:value(scope,"url"),description:value(scope,"description"),email:value(scope,"email"),telephone:value(scope,"telephone")});return;
    }
    if(!/Event(?:Series)?$/i.test(kind))return;
    const host=scope.find('[itemprop="organizer"]').first(),location=scope.find('[itemprop="location"]').first();
    nodes.push({"@type":kind,name:value(scope,"name"),description:value(scope,"description"),startDate:value(scope,"startDate"),endDate:value(scope,"endDate"),url:value(scope,"url"),organizer:host.length?{name:value(host,"name")||clean(host.attr("content")||host.text()),url:value(host,"url")||clean(host.attr("href"))}:null,location:location.length?{name:value(location,"name")||clean(location.attr("content")||location.text())}:null});
  });
  return nodes;
}
function explicitCardDate(text) {
  const months="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  return text.match(new RegExp("\\b\\d{1,2}\\s+"+months+"\\s+20\\d{2}\\b","i"))?.[0]||text.match(new RegExp("\\b"+months+"\\s+\\d{1,2},?\\s+20\\d{2}\\b","i"))?.[0]||"";
}
// Event cards nested under a real first-party portfolio heading often omit
// JSON-LD. Keep card title/date and the exact ownership heading as evidence.
function scopedPortfolioEvents($,page,name,now,asUrl) {
  const events=[],seen=new Set();
  const headingPattern=/^(?:our (?:own |annual |flagship |signature |upcoming |past )?(?:events|exhibitions|conferences|summits|trade shows|trade fairs)|our event portfolio|self[ -]conceptuali[sz]ed exhibitions|flagship events)\s*[:–-]?$/i;
  $("h1,h2,h3,h4,strong").each((_,element)=>{
    const heading=$(element),label=clean(heading.text());
    if(!headingPattern.test(label)||heading.closest("nav,footer,header").length)return;
    let section=heading.closest('section,[class*=events],[id*=events],[class*=portfolio]');
    if(!section.length)section=heading.parent().parent();
    const sectionText=clean(section.text());
    if(!section.length||section.is("body,html")||sectionText.length>20000||sectionText.length<20)return;
    if(/^flagship/i.test(label)&&!name&&!/\bour flagship\b/i.test(sectionText))return;
    section.find("article,li,[class*=event-card],[class*=event-item],[class*=card],a[href]").slice(0,75).each((_,el)=>{
      const card=$(el),anchor=card.is("a")?card:card.find("a[href]").first(),cardText=clean(card.text());
      const title=clean(card.find("h1,h2,h3,h4,h5").first().text()||anchor.attr("aria-label")||anchor.find("img[alt]").first().attr("alt")||anchor.text());
      if(!title||title===label||title.length<5||title.length>120||/^(?:read more|learn more|view all|register now|get your pass|book your pass|book your spot|visit website|event calendar|events|upcoming events|click here)$/i.test(title))return;
      const categories=eventCategory(title+" "+label);if(categories.every(category=>category==="Other"))return;
      const date=clean(card.find("time").first().attr("datetime")||card.find("time").first().text()||explicitCardDate(cardText)||title.match(/\b20\d{2}\b/)?.[0]);
      if(!date)return;
      const attributed=name&&new RegExp("organi[sz]ed by\\s+"+name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i").test(cardText);
      const key=norm(title)+"|"+date;if(seen.has(key))return;seen.add(key);
      events.push({name:title,date,endDate:"",venue:"",eventCity:"",eventCountry:"",website:asUrl(anchor.attr("href")),organizer:attributed?name:"",owned:true,ownershipKind:attributed?"explicit":"scoped_portfolio",ownershipExcerpt:attributed?cardText.slice(0,500):label+" | "+title+" | "+date,categories,timing:eventDateTiming(date,now),source:page.url});
    });
  });
  return events;
}
const address = a => typeof a === "object" && a ? [a.streetAddress,a.addressLocality,a.addressRegion,a.postalCode,a.addressCountry?.name || a.addressCountry].map(clean).filter(Boolean).join(", ") : "";
const sameSite = (a,b) => {try {return rootDomain(new URL(a,b).hostname) === rootDomain(new URL(b).hostname);} catch {return false;}};
export function eventDateTiming(date, now) {
  const months=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const dm=String(date).match(/^(\d{1,2})\s+([a-z]+)\s+(20\d{2})$/i);
  const md=String(date).match(/^([a-z]+)\s+(\d{1,2}),?\s+(20\d{2})$/i);
  const words=dm?[dm[1],dm[2],dm[3]]:md?[md[2],md[1],md[3]]:null;
  if(words){
    const month=months.indexOf(words[1].slice(0,3).toLowerCase());
    if(month<0)return "unclear";
    const iso=words[2]+"-"+String(month+1).padStart(2,"0")+"-"+String(words[0]).padStart(2,"0");
    return eventDateTiming(iso,now);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(date)) {
    const day = date.slice(0,10), d = new Date(day + "T00:00:00Z");
    if (!Number.isNaN(+d) && d.toISOString().slice(0,10) === day) return day >= now.toISOString().slice(0,10) ? "upcoming" : "past";
    return "unclear";
  }
  // A current-month or year-only date cannot establish whether the event remains upcoming.
  return eventTiming(date, now) === "upcoming" && !date.includes(String(now.getFullYear())) ? "upcoming" : eventTiming(date, now) === "past" ? "past" : "unclear";
}
export function pageEvidence(page, { external = false, now = new Date() } = {}) {
  const $ = cheerio.load(page.html || "");
  const nodes = [...ldNodes($),...microdataNodes($)];
  const title = clean($("title").text()), desc = clean($('meta[name="description"],meta[property="og:description"]').first().attr("content"));
  const siteName = clean($('meta[property="og:site_name"]').attr("content"));
  const org = nodes.find(n => isOrg(n) && n.url && sameSite(n.url,page.url)) || nodes.find(n => isOrg(n) && norm(n.name) && norm(n.name) === norm(siteName));
  const name = clean(org?.name) || siteName || clean($("meta[name=application-name]").attr("content"));
  const asUrl = value => {if(typeof value!=="string"||!value.trim())return "";try {const u=new URL(value,page.url);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}};
  const byId = new Map(nodes.filter(n=>n["@id"]).map(n=>[asUrl(n["@id"]),n]));
  const resolveRef = n=>{
    if(typeof n==="string")return /^(?:https?:|#)/i.test(n)?byId.get(asUrl(n))||null:{name:clean(n)};
    return n&&typeof n==="object"?(byId.get(asUrl(n["@id"]))||n):null;
  };
  const facts = {};
  const put = (key, value) => { if (clean(value)) facts[key] = {value: clean(value), url: page.url}; };
  put("company",name); put("meta_title",title); put("meta_description",desc); put("description",clean(org?.description) || desc);
  if (org) {
    put("email",clean(org.email).replace(/^mailto:/i,"")); put("phone",org.telephone);
    put("address",address(org.address)); put("city",org.address?.addressLocality); put("state",org.address?.addressRegion); put("country",org.address?.addressCountry?.name || org.address?.addressCountry);
  }
  // Restrict fallback contacts to company contact/footer zones and the site's domain.
  const zones = $("footer, [class*=footer], [id*=footer]");
  const contactPage = /(?:^|\/)(?:contact|contact-us|reach-us)(?:[-_/.]|$)/i.test(new URL(page.url).pathname);
  const legalPage=/^\/(?:terms-of-service|terms-and-conditions|legal-notice|imprint|impressum)\/?$/i.test(new URL(page.url).pathname);
  if(contactPage||legalPage){
    const copy=$("body").clone();
    copy.find("nav,header,footer,script,style,form,noscript,svg").remove();
    copy.find("br,p,li,td,div,h1,h2,h3").after("\n");
    const lines=copy.text().split(/\n/).map(clean).filter(Boolean);
    if(contactPage&&!facts.phone){
      const phones=[...new Set(lines.filter(line=>/^\+\d[\d .()-]{7,24}\d$/.test(line)&&line.replace(/\D/g,"").length<=15))];
      if(phones.length===1&&!/\b(?:sponsor|speaker|exhibitor|venue) contacts?\b/i.test(lines.join(" ")))put("phone",phones[0]);
    }
    for(const [i,line] of lines.entries()){
      const company=line.match(/^company name\s*:\s*(.{2,100}?)\s*$/i)?.[1];
      if(company&&legalPage&&!/@|https?:|[<>]/i.test(company)){put("company",company);facts.company.legal=true;}
      const office=line.match(/^(?:company address|registered office(?: address)?|office address|business address|address)\s*:\s*(.{12,220})$/i)?.[1];
      if(!office||!/[0-9]/.test(office)||/venue|exhibitor|sponsor|speaker|@|https?:/i.test(office+" "+(lines[i-1]||"")))continue;
      if(!facts.address)put("address",office);
      const city=lines[i-1]||"";
      if(!facts.city&&/^[\p{L} .'-]{2,45}$/u.test(city)&&office.toLowerCase().includes(", "+city.toLowerCase()+" "))put("city",city);
      const country=office.match(/\b\d{4,6},\s*([\p{L} .'-]{2,40})$/u)?.[1];
      if(!facts.country&&country)put("country",country);
      break;
    }
  }
  const main = $("main, [role=main], footer");
  const zone = contactPage ? (main.length?main:$("body")) : zones;
  zone.find('a[href^="mailto:"]').each((_,e) => {
    const email = clean($(e).attr("href")).slice(7).split("?")[0];
    if (!facts.email && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) && rootDomain(email.split("@")[1]) === rootDomain(new URL(page.url).hostname)) put("email",email);
  });
  zone.find('a[href^="tel:"]').each((_,e) => {
    const phone = clean($(e).attr("href")).slice(4); if (!facts.phone && /^\+?[\d\s().-]{8,23}$/.test(phone) && phone.replace(/\D/g,"").length >= 8) put("phone",phone);
  });
  const events = [];
  for (const n of nodes.filter(isEvent)) {
    const name0=clean(n.name);
    if(!name0)continue;
    const candidates=[].concat(n.organizer||[]).map(resolveRef).filter(Boolean);
    const ownedOrganizer=candidates.find(o=>clean(o.name)&&((name&&norm(o.name)===norm(name))||(o.url&&sameSite(o.url,page.url)&&new URL(o.url,page.url).pathname==="/")));
    const organizer=clean((ownedOrganizer||candidates[0])?.name);
    const owned=Boolean(ownedOrganizer);
    const date = clean(n.startDate);
    const place=resolveRef([].concat(n.location||[])[0]);
    const addr=resolveRef(place?.address);
    const event = {name:name0, date, endDate:clean(n.endDate), venue:clean(place?.name)||clean(n.location), eventCity:clean(addr?.addressLocality),eventRegion:clean(addr?.addressRegion), eventCountry:clean(addr?.addressCountry?.name || addr?.addressCountry), website:n.url?asUrl(n.url):"", organizer, owned, categories:eventCategory(name0 + " " + clean(n.description)), timing:eventDateTiming(date,now), source:page.url};
    events.push(event);
  }
  // Event cards with an explicit owned portfolio or named organiser and a concrete date.
  const portfolioPattern=/\b(?:our (?:upcoming )?(?:events|exhibitions|conferences|summits)|event portfolio)\b/i;
  const portfolioHeading=$("h1,h2,h3,nav a").toArray().map(el=>clean($(el).text())).find(text=>portfolioPattern.test(text))||"";
  const ownedPortfolio=Boolean(portfolioHeading);
  $("article, [class*=event-card], [class*=event-item], [class*=event-listing]").each((_,el)=>{
    const card=$(el), title=clean(card.find("h1,h2,h3,h4").first().text());
    const date=clean(card.find("time").first().attr("datetime") || card.find("time").first().text() || clean(card.text()).match(/\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i)?.[0] || clean(card.text()).match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+20\d{2}\b/i)?.[0]);
    const cardText=clean(card.text()), attributed=name && cardText.toLowerCase().includes(("organised by "+name).toLowerCase()) || name && cardText.toLowerCase().includes(("organized by "+name).toLowerCase());
    const admission=card.find("a,button").toArray().some(el=>/register now|get your pass|book your pass|book your spot|visit website/i.test(clean($(el).text())));
    const owned=Boolean(ownedPortfolio||attributed);
    if(!title || title.length>120 || !date || (!owned&&!admission) || eventCategory(title).every(c=>c==="Other")) return;
    const location=clean(card.find("[itemprop=location],[class*=venue]").first().text());
    const official=card.find("a[href]").filter((_,a)=>/^visit (?:event )?website$/i.test(clean($(a).text()))).first();
    const href=official.attr("href")||card.find("a[href]").first().attr("href");let website="";
    if(href)website=asUrl(href);
    events.push({name:title,date,endDate:"",venue:location,eventCity:"",eventCountry:"",website,organizer:attributed?name:owned?clean(org?.name)||siteName:"",owned,ownershipExcerpt:attributed?cardText.slice(0,500):owned?portfolioHeading+" | "+title+" | "+date:"",categories:eventCategory(title),timing:eventDateTiming(date,now),source:page.url});
  });
  events.push(...scopedPortfolioEvents($,page,name,now,asUrl));
  // Only explicit company footer or contact facts, no event venues or participant contacts.
  const zoneText=clean(zone.text());
  if(!facts.email) for(const email of zoneText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/gi)||[]){
    if(rootDomain(email.split("@")[1])===rootDomain(new URL(page.url).hostname)){put("email",email);break;}
  }
  if(!facts.phone){
    const phone=zoneText.match(/\b(?:Phone|Tel(?:ephone)?|Mobile|Call)\s*[:.]?\s*(\+?[\d][\d\s().-]{7,22}\d)/i)?.[1]?.trim();
    if(phone&&phone.replace(/\D/g,"").length>=8&&phone.replace(/\D/g,"").length<=15)put("phone",phone);
  }
  if(!facts.address && !/\bvenue\b/i.test(zoneText)) {
    const a=clean(zone.find("address").first().text());if(a&&/\d/.test(a)&&a.length<220)put("address",a);
  }
  $("script,style,noscript,svg,iframe").remove();
  $("br,p,div,h1,h2,h3,h4,h5,li,td,th,section,article,header,footer,nav,a").after(" ");
  const text = [title,desc,clean($("body").text())].filter(Boolean).join("\n").slice(0,24000);
  return {url:page.url, external, fetchedAt:page.fetchedAt || now.toISOString(), httpStatus:page.code || 0, hash:createHash("sha256").update(String(page.html || text)).digest("hex"), text, facts, events, error:page.err || null,errorCategory:page.errorCategory || null};
}
export function combineEvidence(pages) {
  const own = pages.filter(p => !p.external && !p.error);
  const fields = {}, sources = {};
  for (const p of own) for (const [key,fact] of Object.entries(p.facts)) if (!fields[key]) {fields[key]=fact.value;sources[key]=fact.url;}
  const legal=own.find(p=>p.facts?.company?.legal);
  if(legal){fields.company=legal.facts.company.value;sources.company=legal.url;}
  // Prefer matching company-domain emails. On an explicitly designated contact
  // page, a labelled address can also be a legitimate off-domain business email.
  const host=own[0]?.url?rootDomain(new URL(own[0].url).hostname):"";
  for(const page of own){
    const text=String(page.text||"");
    const contact=/(?:^|\/)(?:contact|contact-us|reach-us)(?:[-_/.]|$)/i.test(new URL(page.url).pathname);
    if(contact&&!fields.phone){const phone=text.match(/\b(?:business phone|phone|tel(?:ephone)?|mobile|call us)\s*[:.]?\s*(\+?[\d][\d\s().-]{7,22}\d)/i)?.[1]?.trim();if(phone&&phone.replace(/\D/g,"").length>=8&&phone.replace(/\D/g,"").length<=15){fields.phone=phone;sources.phone=page.url;}}
    if(!fields.email||rootDomain(fields.email.split("@")[1])!==host){
      const addresses=contact?(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[]):[];
      const matching=addresses.find(email=>rootDomain(email.split("@")[1])===host);
      const labelled=contact&&text.match(/\b(?:business email|e[ -]?mail|email us|contact us at)\s*[:.]?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i)?.[1];
      const email=matching||(!fields.email&&labelled);
      if(email){fields.email=email;sources.email=page.url;}
    }
  }
  const unsuitable=/^(?:no[._-]?reply|donotreply|privacy|abuse|careers|jobs|webmaster|dpo)@/i;
  if(unsuitable.test(fields.email)){delete fields.email;delete sources.email;}
  let best=fields.email&&rootDomain(fields.email.split("@")[1])===host?1:0;
  for(const page of own){
    const contact=/\/(?:contact|reach-us|enquir|about|connect)/i.test(new URL(page.url).pathname);
    for(const email of String(page.text||"").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)||[]){
      if(!/^(?:info|hello|contact|sales|events|enquiries|inquiries|business|partnerships|sponsorship)@/i.test(email)||rootDomain(email.split("@")[1])!==host)continue;
      const rank=2+Number(contact);
      if(rank>best){best=rank;fields.email=email;sources.email=page.url;}
    }
  }
  const directory=own.some(directoryPositioning),homepage=own.find(p=>p.url&&URL.canParse(p.url)&&new URL(p.url).pathname==="/")||own[0];
  const ownedEvents=own.flatMap(page=>(page.events||[]).filter(event=>event.owned&&!participantOnlyPage(page)&&(!directory||eventBelongsToSite(page,event,homepage))));
  const events = [...new Map(ownedEvents.map(e=>[norm(e.name)+"|"+e.date,e])).values()];
  const upcoming=projectEvents(events,fields,sources);
  fields.website = own[0]?.url || "";
  if(fields.website)sources.website=fields.website;
  fields.domain_match = fields.email ? rootDomain(fields.email.split("@")[1]) === rootDomain(new URL(fields.website).hostname) ? "Website domain matching" : "Domain differs" : "No verified contact email";
  if(sources.email)sources.domain_match=sources.email;
  return {fields,sources,events,upcoming};
}

export function projectEvents(events,fields,sources){
  const upcoming = events.filter(e=>e.timing==="upcoming").sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const next=upcoming[0];
  if(next) Object.assign(fields,{event_end:next.endDate,event_city:next.eventCity,event_region:next.eventRegion,event_country:next.eventCountry,event_source:next.source});
  fields.event_history=events.map(e=>[e.name,e.timing,e.date,e.endDate,e.venue,e.eventCity,e.eventRegion,e.eventCountry,e.organizer,e.source].filter(Boolean).join(" | ")).join("\n");
  fields.organiser ||= events.find(e=>e.organizer)?.organizer || "";
  fields.event = upcoming[0]?.name || ""; fields.event_date = upcoming[0]?.date || "";
  fields.event_venue = upcoming[0]?.venue || ""; fields.event_website = upcoming[0]?.website || "";
  fields.event_category = [...new Set(events.flatMap(e=>e.categories))].join(", ");
  fields.events = upcoming.length ? JSON.stringify(upcoming) : "";
  const firstUpcoming=upcoming[0];
  const organiserEvent=events.find(e=>e.organizer);
  if(organiserEvent)sources.organiser=organiserEvent.source;
  for(const k of ["event","event_date","event_venue","event_website","events","event_end","event_city","event_region","event_country","event_source"])if(fields[k]&&firstUpcoming)sources[k]=firstUpcoming.source;
  if(fields.event_category&&events[0])sources.event_category=events[0].source;
  if(events.length)sources.event_history=events[0].source;
  return upcoming;
}
