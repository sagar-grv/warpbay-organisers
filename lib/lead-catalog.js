import {RESULT_PAGE_SIZE,SALES_STAGES,getDiscoveredEvents} from "./screen-shared.js";
import {eventDateTiming} from "./evidence.js";

export const CATALOG_LIMIT=50000;
export const CATALOG_EXPORT_SIZE=1000;
export const CATALOG_FIELDS=["company","organiser","email","phone","country","state","city","event_category","event_city","event_region","event_country"];
export const CATALOG_CATEGORIES=["all","ready","confirmed","keyword","conflict","review","not-organiser"];
const day=86400000;
const stamp=v=>Number.isFinite(Date.parse(v))?Date.parse(v):0;
const verdict=r=>r?.organizer===true?"confirmed":r?.organizer===false?"not-organiser":"review";
const publicSource=v=>typeof v==="string"&&/^https?:\/\//i.test(v);
export function domainKey(url){
 try {const u=new URL(url);return /^https?:$/.test(u.protocol)?u.hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,""):"";}catch{return "";}
}
export function catalogObservation(job,row){
 const r=row.r||{};
 return {jobId:job.id,jobName:job.name,jobAt:job.at,at:row.at,url:row.url,status:row.status,r:{
  organizer:r.organizer??null,engine:r.engine,reviewedAt:r.reviewedAt,reason:r.reason,stage:r.stage,stageUpdatedAt:r.stageUpdatedAt,score:r.score,confidence:r.confidence,
  fields:Object.fromEntries(CATALOG_FIELDS.map(k=>[k,r.fields?.[k]])),
  fieldSources:{email:r.fieldSources?.email,phone:r.fieldSources?.phone},
  keywordQualification:r.keywordQualification,discoveredEvents:r.discoveredEvents,events:r.events,upcomingEvents:r.upcomingEvents
 }};
}
export async function readCatalogObservations(db){
 if(db.catalogObservations)return db.catalogObservations();
 const out=[];
 for(const job of await db.list()){
  if(job.state==="hidden"||job.legacy)continue;
  const data=await db.read(job.id);
  for(const row of data?.rows||[]){
   if(row.status!=="done")continue;
   out.push(catalogObservation(data.job,row));
   if(out.length>CATALOG_LIMIT)throw new RangeError("The directory exceeds its current 50,000 completed-observation limit.");
  }
 }
 return out;
}
function datedEvents(r,now){
 // Accept explicit full dates, including ISO timestamps and named months, not a year alone.
 const fullDate=/^(?:\d{4}-\d{2}-\d{2}(?:T.*)?|\d{1,2}\s+[a-z]+\s+20\d{2}|[a-z]+\s+\d{1,2},?\s+20\d{2})$/i;
 return getDiscoveredEvents(r).filter(e=>fullDate.test(e.date)&&! /Event(?:Cancelled|Postponed)/i.test(e.eventStatus||"")&&eventDateTiming(e.date,new Date(now))==="upcoming"&&publicSource(e.source)).slice(0,5);
}
export function buildCatalog(rows,{now=Date.now()}={}){
 if(rows.length>CATALOG_LIMIT)throw new RangeError("The directory exceeds its current 50,000 completed-observation limit.");
 const groups=new Map();
 for(const obs of rows){
  const key=domainKey(obs.url);if(!key||obs.status!=="done")continue;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(obs);
 }
 const leads=[];
 for(const [domain,observations] of groups){
  observations.sort((a,b)=>stamp(b.jobAt)-stamp(a.jobAt)||stamp(b.at)-stamp(a.at)||a.jobId.localeCompare(b.jobId)||a.url.localeCompare(b.url));
  const human=observations.filter(o=>o.r?.engine==="human").sort((a,b)=>stamp(b.r?.reviewedAt||b.at)-stamp(a.r?.reviewedAt||a.at)||a.jobId.localeCompare(b.jobId))[0];
  const chosen=human||observations[0],r=chosen.r||{},decision=verdict(r);
  const comparable=human?observations.filter(o=>o===human||stamp(o.jobAt)>stamp(human.r?.reviewedAt||human.at)):observations;
  const explicit=new Set(comparable.map(o=>verdict(o.r)).filter(v=>v!=="review"));
  const conflict=explicit.size>1;
  const keywords=(r.keywordQualification?.matched===true?r.keywordQualification.matches||[]:[]).filter(x=>x?.keyword&&publicSource(x.source));
  const keywordMatched=r.keywordQualification?.matched===true;
  const fields=r.fields||{},sources=r.fieldSources||{};
  const contact=Boolean((fields.email&&publicSource(sources.email))||(fields.phone&&publicSource(sources.phone)));
  const stale=!stamp(chosen.jobAt)||now-stamp(chosen.jobAt)>90*day;
  const upcoming=datedEvents(r,now);

  // Outreach history is independent from a new crawl; a rescan must not make an already-contacted lead look new.
  const staged=observations.filter(o=>SALES_STAGES.includes(o.r?.stage)).sort((a,b)=>stamp(b.r.stageUpdatedAt||b.at)-stamp(a.r.stageUpdatedAt||a.at)||a.jobId.localeCompare(b.jobId))[0];
  const stage=decision==="confirmed"?(staged?.r.stage||"New"):"";
  const ready=decision==="confirmed"&&!conflict&&!stale&&contact&&["New","Researching","Ready"].includes(stage);
  const followup={Contacted:"Review previous outreach before following up",Replied:"Review the response and next step",Closed:"Closed; do not start duplicate outreach"}[stage];
  const nextAction=conflict?"Resolve contradictory ownership evidence":decision!=="confirmed"?"Review organiser ownership":followup|| (stale?"Refresh website evidence":!contact?"Find a source-backed business contact":"Research fit and prepare outreach");
  leads.push({domain,url:chosen.url,jobId:chosen.jobId,jobName:chosen.jobName,jobAt:chosen.jobAt,decision,manual:Boolean(human),conflict,keywordMatched,keywords,fields,sources,contact,stale,ready,stage,stageJobId:staged?.jobId||chosen.jobId,stageUrl:staged?.url||chosen.url,upcoming,reason:r.reason||"",score:r.score??null,nextAction,observations:observations.length,sourcesCount:new Set(observations.map(o=>o.jobId)).size,history:observations.slice(0,12).map(o=>({jobId:o.jobId,jobName:o.jobName,url:o.url,jobAt:o.jobAt,decision:verdict(o.r),manual:o.r?.engine==="human"}))});
 }
 leads.sort((a,b)=>Number(b.ready)-Number(a.ready)||Number(b.conflict)-Number(a.conflict)||Number(b.decision==="confirmed")-Number(a.decision==="confirmed")||Number(b.keywordMatched)-Number(a.keywordMatched)||b.upcoming.length-a.upcoming.length||a.domain.localeCompare(b.domain));
 return leads;
}
export function catalogQuery(params){
 const category=params.get("category");
 return {category:CATALOG_CATEGORIES.includes(category)?category:"all",search:String(params.get("search")||"").trim().slice(0,200).toLowerCase(),geo:String(params.get("geo")||"").trim().slice(0,120).toLowerCase(),upcoming:params.get("upcoming")==="true",contact:params.get("contact")==="true",page:Math.max(0,Math.min(CATALOG_LIMIT,Math.floor(Number(params.get("page"))||0)))};
}
export function filterCatalog(leads,q){
 return leads.filter(l=>{
  if(q.category==="ready"&&!l.ready)return false;
  if(q.category==="confirmed"&&l.decision!=="confirmed")return false;
  if(q.category==="keyword"&&(!l.keywordMatched||l.decision==="confirmed"))return false;
  if(q.category==="conflict"&&!l.conflict)return false;
  if(q.category==="review"&&l.decision!=="review")return false;
  if(q.category==="not-organiser"&&l.decision!=="not-organiser")return false;
  if(q.upcoming&&!l.upcoming.length||q.contact&&!l.contact)return false;
  const f=l.fields;
  if(q.geo&&![f.country,f.state,f.city,f.event_city,f.event_region,f.event_country,...l.upcoming.flatMap(e=>[e.eventCity,e.eventRegion,e.eventCountry,e.venue])].join(" ").toLowerCase().includes(q.geo))return false;
  return !q.search||[l.domain,f.company,f.organiser,f.email,f.event_category,...l.keywords.map(k=>k.keyword),...l.upcoming.map(x=>x.name)].join(" ").toLowerCase().includes(q.search);
 });
}
export function catalogPage(leads,q){
 const filtered=filterCatalog(leads,q),page=Math.min(q.page,Math.max(0,Math.ceil(filtered.length/RESULT_PAGE_SIZE)-1));
 return {rows:filtered.slice(page*RESULT_PAGE_SIZE,(page+1)*RESULT_PAGE_SIZE),page,total:filtered.length,summary:{unique:leads.length,observations:leads.reduce((n,l)=>n+l.observations,0),confirmed:leads.filter(l=>l.decision==="confirmed").length,keyword:leads.filter(l=>l.keywordMatched&&l.decision!=="confirmed").length,ready:leads.filter(l=>l.ready).length,conflicts:leads.filter(l=>l.conflict).length}};
}
const cell=v=>{const s=String(v??"");return /^[=+\-@\t\r\n]/.test(s)?"'"+s:s;};
export function catalogTable(leads){
 const head=["Website domain","Company","Organiser","Ownership decision","Conflicting evidence","Human review","Keyword-qualified","Matched keywords","Keyword sources","Actionable","Next action","Contact email","Email source","Phone","Phone source","Office location","Event categories","Upcoming event leads (ownership may be unverified)","Sales stage","Sales stage source job ID","Source job","Source job ID","Source website","Source job date","Completed observations","Stale evidence"];
 const rows=leads.map(l=>[l.domain,l.fields.company,l.fields.organiser,l.decision,l.conflict?"Yes":"No",l.manual?"Yes":"No",l.keywordMatched?"Yes":"No",l.keywords.map(k=>k.keyword).join(", "),l.keywords.map(k=>k.source).join("\n"),l.ready?"Yes":"No",l.nextAction,l.fields.email,l.sources.email,l.fields.phone,l.sources.phone,[l.fields.city,l.fields.state,l.fields.country].filter(Boolean).join(", "),l.fields.event_category,l.upcoming.map(e=>[e.name,e.date,e.ownershipVerified?"Confirmed ownership":"Needs ownership review",e.source].join(" | ")).join("\n"),l.stage,l.stageJobId,l.jobName,l.jobId,l.url,l.jobAt,l.observations,l.stale?"Yes":"No"].map(cell));
 return {head,rows};
}
