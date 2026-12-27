// Evidence from a website is untrusted text. Extract only facts with a source.
import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { eventTiming } from "./qualify.js";
import {directoryPositioning,eventBelongsToSite,participantOnlyPage} from "./organiser-evidence.js";
import {clean,norm,textValue,isEvent,structuredGraph,publicUrl,sameHost,rootUrl,businessEmail,businessPhone,siteMailbox,contactPage as isContactPage,legalPage as isLegalPage,contactCandidates} from "./extraction-data.js";
import {OWNERSHIP_SCOPE_VERSION,TESTIMONIAL_SELECTOR} from "./ownership-scope.js";
export const eventCategory = title => {
  const categories = [];
  for (const [label, pattern] of [["Conference", /\bconference\b/i], ["Summit", /\bsummit\b/i], ["B2B Exhibition", /\bb2b exhibition\b/i], ["Exhibition", /\bexhibition\b/i], ["Trade Show", /\btrade[- ]shows?\b/i], ["Expo", /\bexpo\b/i], ["Awards Event", /\bawards?\b/i]]) {
    if (pattern.test(title)) categories.push(label);
  }
  return categories.length ? categories : ["Other"];
};
function microdataNodes($) {
  const nodes=[];
  const value=(scope,key)=>{
    const item=scope.find(`[itemprop~="${key}"]`).filter((_,el)=>$(el).parents("[itemscope]").first()[0]===scope[0]).first();
    return clean(item.attr("content")||item.attr("datetime")||item.attr("href")||item.text());
  };
  const locationAddress=scope=>{
    const a=scope.find('[itemprop="address"][itemscope]').first();
    return Object.fromEntries(["streetAddress","addressLocality","addressRegion","postalCode","addressCountry"].map(k=>[k,value(a.length?a:scope,k)]));
  };
  const type=scope=>String(scope.attr("itemtype")||"").split("/").pop();
  $("[itemscope][itemtype]").each((_,element)=>{
    const scope=$(element),kind=type(scope);
    if(scope.closest(TESTIMONIAL_SELECTOR).length)return;
    if(/^(?:Organization|LocalBusiness|Corporation)$/i.test(kind)){
      nodes.push({"@type":kind,name:value(scope,"name"),url:value(scope,"url"),description:value(scope,"description"),email:value(scope,"email"),telephone:value(scope,"telephone"),address:locationAddress(scope)});return;
    }
    if(!/Event(?:Series)?$/i.test(kind))return;
    const host=scope.find('[itemprop="organizer"]').first(),location=scope.find('[itemprop="location"]').first();
    nodes.push({"@type":kind,name:value(scope,"name"),description:value(scope,"description"),startDate:value(scope,"startDate"),endDate:value(scope,"endDate"),url:value(scope,"url"),organizer:host.length?{name:value(host,"name")||clean(host.attr("content")||host.text()),url:value(host,"url")||clean(host.attr("href"))}:null,location:location.length?{name:value(location,"name")||clean(location.attr("content")||(!location.is("[itemscope]")?location.text():"")),address:locationAddress(location)}:null});
  });
  return nodes;
}
// Parse only explicit calendar dates/ranges using month names or ISO dates.
// A year alone stays an edition label, not a fabricated full date.
export function explicitEventDates(text){
  const months="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const range=text.match(new RegExp("\\b(\\d{1,2})\\s*[–—-]\\s*(\\d{1,2})\\s+("+months+")\\s+(20\\d{2})\\b","i"));
  if(range)return {date:range[1]+" "+range[3]+" "+range[4],endDate:range[2]+" "+range[3]+" "+range[4]};
  const monthRange=text.match(new RegExp("\\b("+months+")\\s+(\\d{1,2})\\s*[–—-]\\s*(\\d{1,2}),?\\s+(20\\d{2})\\b","i"));
  if(monthRange)return {date:monthRange[2]+" "+monthRange[1]+" "+monthRange[4],endDate:monthRange[3]+" "+monthRange[1]+" "+monthRange[4]};
  const iso=text.match(/\b20\d{2}-\d{2}-\d{2}\b/)?.[0];
  const date=iso||text.match(new RegExp("\\b\\d{1,2}\\s+"+months+"\\s+20\\d{2}\\b","i"))?.[0]||text.match(new RegExp("\\b"+months+"\\s+\\d{1,2},?\\s+20\\d{2}\\b","i"))?.[0]||"";
  return {date,endDate:""};
}
const explicitCardDate=text=>explicitEventDates(text).date;
// A surrounding portfolio label cannot override an explicitly named other host.
function cardAttribution(text,name){
  const mention=/\borgani[sz]ed by\s*:?\s*/i.exec(text);
  if(!mention)return {explicit:false,owned:false};
  const escaped=String(name||"").replace(/[.*+?^\${}()|[\]\\]/g,"\\$&");
  const remainder=text.slice(mention.index+mention[0].length);
  return {explicit:true,owned:Boolean(escaped&&new RegExp("^"+escaped+"(?=$|[.,!?;:)\\]]|\\s+(?:and|with|in|at|on|for|register|visit|book|get|learn|read)\\b)","i").test(remainder))};
}
const blockText=el=>{const copy=el.clone();copy.find("br,p,div,h1,h2,h3,h4,h5,li,td,section,article,span,time,a,button").after(" ");return clean(copy.text());};
// Event cards nested under a real first-party portfolio heading often omit
// JSON-LD. Keep card title/date and the exact ownership heading as evidence.
function scopedPortfolioEvents($,page,name,now,asUrl) {
  const events=[],seen=new Set();
  const headingPattern=/^(?:our (?:own |annual |flagship |signature |upcoming |past )?(?:events|exhibitions|conferences|summits|trade shows|trade fairs)|our event portfolio|self[ -]conceptuali[sz]ed exhibitions|flagship events)\s*[:–-]?$/i;
  $("h1,h2,h3,h4,strong").each((_,element)=>{
    const heading=$(element),label=clean(heading.text());
    if(!headingPattern.test(label)||heading.closest("nav,footer,header,"+TESTIMONIAL_SELECTOR).length)return;
    let section=heading.closest('section,[class*=events],[id*=events],[class*=portfolio]');
    if(!section.length)section=heading.parent();
    const sectionText=clean(section.text());
    if(!section.length||section.is("html")||sectionText.length>20000||sectionText.length<20)return;
    if(/^flagship/i.test(label)&&!name&&!/\bour flagship\b/i.test(sectionText))return;
    section.find("article,li,[class*=event-card],[class*=event-item],[class*=card],a[href]").slice(0,75).each((_,el)=>{
      const card=$(el),anchor=card.is("a")?card:card.find("a[href]").first(),cardText=blockText(card);
      if(card.closest("nav,footer,header,"+TESTIMONIAL_SELECTOR).length)return;
      const prior=card.prevAll("h1,h2,h3,h4").first();
      if(prior.length&&prior[0]!==heading[0]||section.is("body")&&prior[0]!==heading[0])return;
      const title=clean(card.find("h1,h2,h3,h4,h5").first().text()||anchor.attr("aria-label")||anchor.find("img[alt]").first().attr("alt")||anchor.text());
      if(!title||title===label||title.length<5||title.length>120||/^(?:read more|learn more|view all|register now|get your pass|book your pass|book your spot|visit website|event calendar|events|upcoming events|click here)$/i.test(title))return;
      const categories=eventCategory(title+" "+label);if(categories.every(category=>category==="Other"))return;
      const date=clean(card.find("time").first().attr("datetime")||explicitCardDate(cardText)||title.match(/\b20\d{2}\b/)?.[0]);
      if(!date)return;
      const attribution=cardAttribution(cardText,name);if(attribution.explicit&&!attribution.owned)return;const attributed=attribution.owned;
      const key=norm(title)+"|"+date;if(seen.has(key))return;seen.add(key);
      events.push({name:title,date,endDate:explicitEventDates(cardText).endDate,venue:"",eventCity:"",eventCountry:"",website:asUrl(card.find("a[href]").filter((_,a)=>/^visit (?:event )?website$/i.test(clean($(a).text()))).first().attr("href")||anchor.attr("href")),organizer:attributed?name:"",owned:true,ownershipKind:attributed?"explicit":"scoped_portfolio",ownershipExcerpt:attributed?cardText.slice(0,500):label+" | "+title+" | "+date,categories,timing:eventDateTiming(date,now),source:page.url});
    });
  });
  return events;
}
const address = a => typeof a === "object" && a ? [a.streetAddress,a.addressLocality,a.addressRegion,a.postalCode,a.addressCountry?.name || a.addressCountry].map(clean).filter(Boolean).join(", ") : "";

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
  return eventTiming(date, now) === "past" ? "past" : "unclear";
}
export function pageEvidence(page, { external = false, now = new Date() } = {}) {
  const $ = cheerio.load(page.html || "");
  const {nodes,org,siteName,resolve:resolveRef}=structuredGraph($,page.url,microdataNodes($));
  const title = clean($("title").text()), desc = clean($('meta[name="description"],meta[property="og:description"]').first().attr("content"));
  const name = textValue(org?.name,120) || siteName || textValue($("meta[name=application-name]").attr("content"),120);
  const asUrl = value=>publicUrl(value,page.url);
  const facts = {};
  const put = (key,value,rank=50,kind) => {const v=textValue(value,key==="description"||key==="meta_description"?2000:key==="address"?300:220);if(v)facts[key]={value:v,url:page.url,rank,...(kind?{kind}:{})};};
  put("company",name,org?100:65);put("meta_title",title);put("meta_description",desc);
  if(org){
    put("description",org.description,100);
    const a=resolveRef([].concat(org.address||[])[0]);
    put("address",address(a),100);
    put("city",a?.addressLocality,100);put("state",a?.addressRegion,100);
    put("country",resolveRef(a?.addressCountry)?.name||a?.addressCountry,100);
  }
  // The page description is not automatically the company's description.
  if(!facts.description&&new URL(page.url).pathname==="/"&&name&&desc)put("description",desc,45);
  const contactPage=isContactPage(page.url),legalPage=isLegalPage(page.url);
  if(contactPage||legalPage){
    const copy=$("body").clone();
    copy.find("nav,header,footer,script,style,form,noscript,svg,[hidden],[aria-hidden=true]").remove();
    copy.find("br,p,li,td,div,h1,h2,h3").after("\n");
    const lines=copy.text().split(/\n/).map(clean).filter(Boolean);
    for(const [i,line] of lines.entries()){
      const company=line.match(/^company name\s*:\s*(.{2,100}?)\s*$/i)?.[1];
      if(company&&legalPage&&!/@|https?:|[<>]/i.test(company)){put("company",company,120);facts.company.legal=true;}
      const office=line.match(/^(?:company address|registered office(?: address)?|office address|business address|address)\s*:\s*(.{12,220})$/i)?.[1];
      if(!office||!/[0-9]/.test(office)||/venue|exhibitor|sponsor|speaker|partner|hotel|@|https?:/i.test(office+" "+(lines[i-1]||"")))continue;
      if(!facts.address)put("address",office,legalPage?90:80);
      const city=lines[i-1]||"";
      if(!facts.city&&/^[\p{L} .'-]{2,45}$/u.test(city)&&office.toLowerCase().includes(", "+city.toLowerCase()+" "))put("city",city,80);
      const country=office.match(/\b\d{4,6},\s*([\p{L} .'-]{2,40})$/u)?.[1];
      if(!facts.country&&country)put("country",country,legalPage?90:80);
      break;
    }
  }
  for(const [key,value] of Object.entries(contactCandidates($,page.url,org,resolveRef)))put(key,value.value,value.rank,value.kind);
  if(!facts.address){
    const a=$("footer address, [class*=footer] address").first();
    const v=clean(a.text());if(v&&/\d/.test(v)&&v.length<220&&!/\b(?:venue|sponsor|partner|hotel|exhibitor)\b/i.test(v+" "+a.parent().text()))put("address",v,60);
  }
  const events = [];
  for (const n of nodes.filter(isEvent)) {
    const name0=textValue(n.name,180);
    if(!name0)continue;
    const candidates=[].concat(n.organizer||[]).map(resolveRef).filter(Boolean);
    const ownedOrganizer=candidates.find(o=>textValue(o.name,120)&&((name&&norm(o.name)===norm(name)&&(!o.url||sameHost(o.url,page.url)))||rootUrl(o.url,page.url)));
    const organizer=clean((ownedOrganizer||candidates[0])?.name);
    const owned=Boolean(ownedOrganizer);
    const date = textValue(n.startDate,50);
    const places=[].concat(n.location||[]).map(resolveRef).filter(Boolean);
    // A multi-venue event cannot be collapsed to a single guessed location.
    const place=places.length===1?places[0]:null;
    const addr=resolveRef(place?.address)||place;
    const eventStatus=clean(n.eventStatus).split(/[/#:]/).pop();
    const timing=/Event(?:Cancelled|Postponed)/i.test(eventStatus)?"unclear":eventDateTiming(date,now);
    const event = {name:name0,date,endDate:textValue(n.endDate,50),venue:textValue(place?.name)||textValue(n.location),eventCity:textValue(addr?.addressLocality),eventRegion:textValue(addr?.addressRegion),eventCountry:textValue(resolveRef(addr?.addressCountry)?.name||addr?.addressCountry),website:asUrl(n.url),organizer,owned,...(eventStatus?{eventStatus}:{}),categories:eventCategory(name0+" "+clean(n.description)),timing,source:page.url};

    events.push(event);
  }
  // Event cards with an explicit owned portfolio or named organiser and a concrete date.
  const portfolioPattern=/^(?:our (?:upcoming |own |annual |flagship |signature )?(?:events|exhibitions|conferences|summits|trade shows|trade fairs)|our event portfolio)\s*[:–-]?$/i;
  $("article, [class*=event-card], [class*=event-item], [class*=event-listing]").each((_,el)=>{
    const card=$(el), title=textValue(card.find("h1,h2,h3,h4").first().text(),120);
    if(card.closest("nav,footer,header").length)return;
    const preceding=card.prevAll("h1,h2,h3,h4").first();
    const section=card.closest("section,[class*=portfolio]");
    const heading=preceding.length?preceding:section.find("h1,h2,h3,h4").filter((_,el)=>!$(el).closest("article,[class*=event-card],[class*=event-item]").length).first();
    const portfolioHeading=clean(heading.text());
    const ownedPortfolio=portfolioPattern.test(portfolioHeading);
    const dates=explicitEventDates(blockText(card));
    const date=clean(card.find("time").first().attr("datetime") || dates.date);
    const cardText=blockText(card), attribution=cardAttribution(cardText,name), attributed=attribution.owned;
    const admission=card.find("a,button").toArray().some(el=>/register now|get your pass|book your pass|book your spot|visit website/i.test(clean($(el).text())));
    const owned=!card.closest(TESTIMONIAL_SELECTOR).length&&Boolean(attributed||ownedPortfolio&&!attribution.explicit);
    if(!title || title.length>120 || !date || (!owned&&!admission) || eventCategory(title).every(c=>c==="Other")) return;
    const location=textValue(card.find("[itemprop=location],[class*=venue]").first().text());
    const detail=(key)=>textValue(card.find(`[itemprop="${key}"]`).first().attr("content")||card.find(`[itemprop="${key}"]`).first().text());
    const official=card.find("a[href]").filter((_,a)=>/^visit (?:event )?website$/i.test(clean($(a).text()))).first();
    const href=official.attr("href")||card.find("a[href]").first().attr("href");let website="";
    if(href)website=asUrl(href);
    events.push({name:title,date,endDate:clean(card.find("time").eq(1).attr("datetime")||dates.endDate),venue:location,eventCity:detail("addressLocality"),eventRegion:detail("addressRegion"),eventCountry:detail("addressCountry"),website,organizer:attributed?name:owned?clean(org?.name)||siteName:"",owned,ownershipExcerpt:attributed?cardText.slice(0,500):owned?portfolioHeading+" | "+title+" | "+date:"",categories:eventCategory(title),timing:eventDateTiming(date,now),source:page.url});
  });
  events.push(...scopedPortfolioEvents($,page,name,now,asUrl));
  $('script,style,noscript,svg,iframe,[hidden],[aria-hidden=true],[style*="display:none"],[style*="display: none"]').remove();
  $("br,p,div,h1,h2,h3,h4,h5,li,td,th,section,article,header,footer,nav,a,time,button").after(" ");
  const bodyText=clean($("body").text()),text=[title,desc,bodyText].filter(Boolean).join("\n").slice(0,24000);
  const bodyOffset=[title,desc].filter(Boolean).join("\n").length+Number(Boolean(title||desc)&&Boolean(bodyText));
  // Only explicitly marked customer/testimonial blocks are removed from role
  // matching. Preserve original visible text for keyword discovery and sources.
  // Unique exact offsets prevent an omitted quote from masking an unrelated
  // identical first-party sentence elsewhere on the page.
  const ownershipExcluded=[];
  $(TESTIMONIAL_SELECTOR).slice(0,24).each((_,el)=>{
    const block=clean($(el).text());if(block.length<12)return;
    const begin=bodyText.indexOf(block);if(begin<0||bodyText.indexOf(block,begin+1)>=0)return;
    const from=bodyOffset+begin,to=Math.min(text.length,from+block.length);
    if(from<to)ownershipExcluded.push([from,to]);
  });
  return {url:page.url,...(page.renderEngine?{renderEngine:page.renderEngine}:{}), extractionVersion:1,ownershipScopeVersion:OWNERSHIP_SCOPE_VERSION,...(ownershipExcluded.length?{ownershipExcluded}:{}), external, fetchedAt:page.fetchedAt || now.toISOString(), httpStatus:page.code || 0, hash:createHash("sha256").update(String(page.html || text)).digest("hex"), text, facts, events:mergeEventRecords(events), error:page.err || null,errorCategory:page.errorCategory || null};
}
export function combineEvidence(pages) {
  const own = pages.filter(p => !p.external && !p.error);
  const fields={},sources={},selected={};
  for(const p of own)for(const [key,fact] of Object.entries(p.facts||{})){
    const value=key==="email"?businessEmail(fact.value):key==="phone"?businessPhone(fact.value):textValue(fact.value,2000);
    if(!value||fact.url!==p.url)continue;
    const rank=fact.legal?120:Number(fact.rank||50);
    if(!selected[key]||rank>selected[key].rank){selected[key]={rank};fields[key]=value;sources[key]=fact.url;}
  }
  const directory=own.some(directoryPositioning),homepage=own.find(p=>p.url&&URL.canParse(p.url)&&new URL(p.url).pathname==="/")||own[0];
  const ownedEvents=own.flatMap(page=>(page.events||[]).filter(event=>event.owned&&!participantOnlyPage(page)&&(!directory||eventBelongsToSite(page,event,homepage))));
  const events = mergeEventRecords(ownedEvents);
  const upcoming=projectEvents(events,fields,sources);
  fields.website = own[0]?.url || "";
  if(fields.website)sources.website=fields.website;
  fields.domain_match = fields.email ? siteMailbox(fields.email,fields.website) ? "Website domain matching" : "Domain differs" : "No verified contact email";
  if(sources.email)sources.domain_match=sources.email;
  return {fields,sources,events,upcoming};
}

const eventFields=["endDate","venue","eventCity","eventRegion","eventCountry","website","organizer"];
const canonicalDay=date=>{
  const day=String(date||"");
  if(/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(day)&&eventDateTiming(day,new Date("2000-01-01"))!=="unclear")return day.slice(0,10);
  const dm=day.match(/^(\d{1,2})\s+([a-z]+)\s+(20\d{2})$/i),md=day.match(/^([a-z]+)\s+(\d{1,2}),?\s+(20\d{2})$/i);
  const parts=dm?[dm[1],dm[2],dm[3]]:md?[md[2],md[1],md[3]]:null;
  if(parts&&eventDateTiming(day,new Date("2000-01-01"))!=="unclear"){
    const month=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(parts[1].slice(0,3).toLowerCase());
    if(month>=0)return parts[2]+"-"+String(month+1).padStart(2,"0")+"-"+String(parts[0]).padStart(2,"0");
  }
  return day;
};
export const eventKey=e=>norm(e.name)+"|"+canonicalDay(e.date||"");
export function mergeEventRecords(records){
  const groups=new Map();
  for(const event of records){
    if(!event?.name||!event.source)continue;
    const key=eventKey(event);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(event);
  }
  return [...groups.values()].map(group=>{
    const rank=e=>Number(e.owned)*100+eventFields.filter(k=>e[k]).length;
    const sorted=group.slice().sort((a,b)=>rank(b)-rank(a));
    const best={...sorted[0]},fieldSources={...(best.fieldSources||{})};
    for(const k of ["name","date",...eventFields])if(best[k])fieldSources[k]||=best.source;
    // Only enrich identical dated events from equally attributed same-site
    // records; never merge across conflicts or third-party ownership.
    for(const e of sorted.slice(1)){
      if(e.owned!==best.owned||!sameHost(e.source,best.source)||e.organizer&&best.organizer&&norm(e.organizer)!==norm(best.organizer))continue;
      if(["venue","eventCity","eventRegion","eventCountry"].some(k=>e[k]&&best[k]&&norm(e[k])!==norm(best[k])))continue;
      if(/Event(?:Cancelled|Postponed)/i.test(e.eventStatus||"")){best.eventStatus=e.eventStatus;best.timing="unclear";fieldSources.eventStatus=e.fieldSources?.eventStatus||e.source;}
      for(const k of eventFields)if(!best[k]&&e[k]){best[k]=e[k];fieldSources[k]=e.fieldSources?.[k]||e.source;}
    }
    const overrides=Object.fromEntries(Object.entries(fieldSources).filter(([,url])=>url&&url!==best.source));
    const result={...best};delete result.fieldSources;
    return Object.keys(overrides).length?{...result,fieldSources:overrides}:result;
  });
}

export function projectEvents(events,fields,sources){
  const upcoming = events.filter(e=>e.timing==="upcoming").sort((a,b)=>Date.parse(canonicalDay(a.date))-Date.parse(canonicalDay(b.date)));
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
  if(organiserEvent)sources.organiser=organiserEvent.fieldSources?.organizer||organiserEvent.source;
  for(const k of ["event","event_date","event_venue","event_website","events","event_end","event_city","event_region","event_country","event_source"])if(fields[k]&&firstUpcoming){const map={event:"name",event_date:"date",event_venue:"venue",event_website:"website",event_end:"endDate",event_city:"eventCity",event_region:"eventRegion",event_country:"eventCountry"};sources[k]=firstUpcoming.fieldSources?.[map[k]]||firstUpcoming.source;}
  if(fields.event_category&&events[0])sources.event_category=events[0].source;
  if(events.length)sources.event_history=events[0].source;
  return upcoming;
}
