// Shared upload normalization and labels. Deduplicate by website origin (homepage workflow).
import { RANKED_HEAD, rankedRows, sanitizeRankedNotes } from "./llm-extract.js";
export const MAX_URLS=10000;
export function normalize(list,{sampleLimit=0}={}) {
  const samples={invalid:[],duplicates:[]};
  const sample=(key,value)=>{if(samples[key].length<Math.min(sampleLimit,5))samples[key].push(value.slice(0,120)||"(blank)");};
  const seen=new Map(),urls=[];let bad=0,dup=0;
  for(let raw of list) {
    const input=String(raw||"").trim();raw=input;
    try {
      if(!raw || /[\s\\]/.test(raw) || /^https?:\/{3,}/i.test(raw))throw new Error();
      if(!/^https?:\/\//i.test(raw)) {if(raw.includes("://"))throw new Error();raw="https://"+raw;}
      const u=new URL(raw), host=u.hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,"");
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port||!host.includes(".")||/^\d+(?:\.\d+){3}$/.test(host)||/\.(?:local|internal|localhost)$/.test(host))throw new Error();
      if(host.length>253||!host.split(".").every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))throw new Error();
      u.hostname=u.hostname.replace(/\.$/,"");
      u.protocol="https:"; // http inputs upgrade: many organiser sites only serve/redirect properly on https
      const candidate=u.origin+u.pathname;
      if(seen.has(host)){
        const index=seen.get(host);
        if(new URL(urls[index]).pathname==="/"&&u.pathname!=="/")urls[index]=candidate;
        sample("duplicates",host);dup++;continue;
      }
      seen.set(host,urls.length);urls.push(candidate);
    }catch{if(sampleLimit)sample("invalid",input.includes("@")?"(address containing @)":input.split(/[?#]/,1)[0]);bad++;}
  }
  return sampleLimit>0?{urls,bad,dup,samples}:{urls,bad,dup};
}
export const MODES=["rules","hybrid","ai"];
export const FIELDS=[["company","Company"],["organiser","Organiser name"],["website","Website"],["meta_title","Meta title"],["meta_description","Meta description"],["description","Company description"],["email","Business email"],["phone","Business phone"],["address","Office address"],["country","Country"],["state","State"],["city","City"],["event_category","Event categories"],["events","Upcoming events"],["event","First upcoming event"],["event_date","Event date"],["event_end","End date"],["event_venue","Event venue"],["event_city","Event city"],["event_region","Event state / region"],["event_country","Event country"],["event_source","Event source"],["event_history","All identified events"],["event_website","Event website"],["domain_match","Domain match"]];
export const PRIMARY_FIELDS=["company","organiser","website","email","phone","city","state","country","event_category","event","event_date"];
export const EVENT_DETAIL_FIELDS=["events","event","event_date","event_end","event_venue","event_city","event_region","event_country","event_source","event_website"];
export const FIELD_GROUPS=[
  ["Company and contacts",["company","organiser","website","email","phone","address","city","state","country","description"]],
  ["Upcoming event",["event_category",...EVENT_DETAIL_FIELDS,"event_history"]],
  ["Technical and verification metadata",["meta_title","meta_description","domain_match"]]
];
export function extractionQuality({requested=[],pages=[],fields={},events=[],upcoming=[],ownership=null}={}){
  const result={version:1,found:[],notFound:[],incomplete:[],notApplicable:[],notRequested:[],readPages:pages.filter(p=>!p.external&&!p.error).length,failedPages:pages.filter(p=>!p.external&&p.error).length,legacyEvidence:pages.some(p=>!p.external&&!p.error&&!p.extractionVersion)};
  for(const [key] of FIELDS){
    if(!requested.includes(key)){result.notRequested.push(key);continue;}
    if(fields[key]&&!(key==="domain_match"&&!fields.email)){result.found.push(key);continue;}
    if(!result.readPages){result.incomplete.push(key);continue;}
    if(EVENT_DETAIL_FIELDS.includes(key)&&!upcoming.length||key==="domain_match"&&!fields.email||key==="event_history"&&!events.length||key==="organiser"&&ownership===false){
      result.notApplicable.push(key);continue;
    }
    (result.failedPages?result.incomplete:result.notFound).push(key);
  }
  result.eventStatus=upcoming.length?"upcoming_found":events.some(e=>e.timing==="upcoming")?"unverified_event":events.length?"no_confirmed_upcoming_event":"no_event_found";
  return result;
}
export const eventStatusLabel=e=>/EventCancelled/i.test(e?.eventStatus||"")?"Cancelled":/EventPostponed/i.test(e?.eventStatus||"")?"Postponed":e?.timing||"";
export const eventIsUpcoming=e=>e?.timing==="upcoming"&&!/Event(?:Cancelled|Postponed)/i.test(e?.eventStatus||"");
export const projectedEventIsUpcoming=e=>(!e?.timing||e.timing==="upcoming")&&!/Event(?:Cancelled|Postponed)/i.test(e?.eventStatus||"");
export function coverageRecord(result){
  const q=result?.dataQuality;
  return q?.version===1&&["found","notFound","incomplete","notApplicable","notRequested"].every(k=>Array.isArray(q[k]))?q:null;
}
export const label=r=>r.status==="done"?(r.r?.organizer===true?"TRUE":r.r?.organizer===false?"FALSE":"NULL"):r.status==="failed"?"FAILED":r.status.toUpperCase();
export const RESULT_PAGE_SIZE=25;
export const SALES_STAGES=["New","Researching","Ready","Contacted","Replied","Closed"];
export const FAILURE_CATEGORIES={dns:"Domain / DNS",tls:"HTTPS certificate",network:"Connection",timeout:"Timeout",http:"HTTP error",robots:"Robots restriction",blocked:"Blocked address",blocked_or_dns:"DNS or blocked address",unsupported_content:"Unsupported content",processing:"Processing",ai:"AI"};
export const RESULT_FILTERS={search:"",category:"All",geo:"",event:"",minScore:"",minConfidence:"",contacts:false,upcoming:false,stage:"",failure:""};
export const RESULT_VIEWS=["results","review","events","sales"];
export const filterCategories=view=>view==="review"?["All","NULL","FAILED"]:view==="sales"?["All","TRUE","KEYWORD"]:view==="events"?["All","TRUE","FALSE","NULL"]:["All","TRUE","FALSE","NULL","FAILED","QUEUED","RUNNING","RETRY","CANCELLED"];
export function getDiscoveredEvents(result){
 const items=Array.isArray(result?.discoveredEvents)?result.discoveredEvents:Array.isArray(result?.events)?result.events:[];
 return items.filter(e=>e?.name&&e.date&&e.source).map(e=>({...e,ownershipVerified:result?.organizer===true&&(e.ownershipVerified===true||(e.ownershipVerified===undefined&&e.owned===true))}));
}
const eventLocation=events=>events.flatMap(e=>[e.venue,e.eventCity,e.eventRegion,e.eventCountry]);
const eventSearch=events=>events.flatMap(e=>[e.name,...(Array.isArray(e.categories)?e.categories:[])]);
export const priorityScore=row=>Number(row.r?.reviewPriority?.score)||0;
export const keywordMatched=row=>row.status==="done"&&row.r?.keywordQualification?.matched===true;
export const qualifiedLead=row=>label(row)==="TRUE"||keywordMatched(row);
const keywordOnly=row=>keywordMatched(row)&&label(row)!=="TRUE";
export function resultQuery(params){
  const view=RESULT_VIEWS.includes(params.get("view"))?params.get("view"):"results";
  const filters={...RESULT_FILTERS};
  for(const field of ["search","geo","event"])filters[field]=String(params.get(field)||"").trim().slice(0,200);
  for(const field of ["minScore","minConfidence"]){const raw=params.get(field);filters[field]=raw&&Number.isFinite(Number(raw))?String(Math.max(0,Math.min(100,Number(raw)))):"";}
  filters.category=filterCategories(view).includes(params.get("category"))?params.get("category"):"All";
  filters.contacts=params.get("contacts")==="true";filters.upcoming=params.get("upcoming")==="true";
  filters.stage=view==="sales"&&SALES_STAGES.includes(params.get("stage"))?params.get("stage"):"";
  filters.failure=view==="review"&&Object.hasOwn(FAILURE_CATEGORIES,params.get("failure"))?params.get("failure"):"";
  const page=Math.max(0,Math.min(MAX_URLS,Math.floor(Number(params.get("resultPage"))||0)));
  return {view,filters,page};
}
export function matchesResult(row,view,filters){
  const status=label(row),f=row.r?.fields||{},discovery=view==="events"||view==="sales"&&status!=="TRUE",events=discovery?getDiscoveredEvents(row.r):[];
  if(view==="review"&&status!=="NULL"&&status!=="FAILED")return false;
  if(view==="sales"&&!qualifiedLead(row))return false;
  if(view==="events"&&(row.status!=="done"||!events.length))return false;
  if(filters.category==="KEYWORD"&&!keywordOnly(row))return false;
  if(!["All","KEYWORD"].includes(filters.category)&&status!==filters.category)return false;
  if(filters.geo&&![f.country,f.state,f.city,f.event_city,f.event_region,f.event_country,f.event_venue,...eventLocation(events)].join(" ").toLowerCase().includes(filters.geo.toLowerCase()))return false;
  if(filters.event&&![f.event_category,...eventSearch(events)].join(" ").toLowerCase().includes(filters.event.toLowerCase()))return false;
  if(filters.minScore&&Number(row.r?.score||0)<Number(filters.minScore))return false;
  if(filters.minConfidence&&Number(row.r?.confidence||0)<Number(filters.minConfidence))return false;
  if(filters.stage&&(status!=="TRUE"||(row.r?.stage||"New")!==filters.stage))return false;
  if(filters.failure&&(status!=="FAILED"||row.r?.errorCategory!==filters.failure))return false;
  if(filters.contacts&&!f.email&&!f.phone)return false;
  if(filters.upcoming&&!(discovery?events.some(eventIsUpcoming):row.r?.upcomingEvents?.some(projectedEventIsUpcoming)))return false;
  return !filters.search||[row.url,f.company,f.organiser,f.email,row.r?.reason,...eventSearch(events)].join(" ").toLowerCase().includes(filters.search.toLowerCase());
}
export function pageResults(jr,{view,filters,page}){
  const results=jr.rows.filter(row=>matchesResult(row,view,filters));
  if(view==="sales")results.sort((a,b)=>{
    const contact=r=>Boolean(r.r?.fields?.email||r.r?.fields?.phone);
    const upcoming=r=>Boolean(r.r?.upcomingEvents?.length);
    return Number(label(b)==="TRUE")-Number(label(a)==="TRUE")||Number(upcoming(b))-Number(upcoming(a))||Number(contact(b))-Number(contact(a))||Number(b.r?.score||0)-Number(a.r?.score||0)||a.url.localeCompare(b.url);
  });
  if(view==="review")results.sort((a,b)=>Number(label(a)==="FAILED")-Number(label(b)==="FAILED")||priorityScore(b)-priorityScore(a)||a.url.localeCompare(b.url));
  if(view==="events")results.sort((a,b)=>Number(getDiscoveredEvents(b.r).some(eventIsUpcoming))-Number(getDiscoveredEvents(a.r).some(eventIsUpcoming))||a.url.localeCompare(b.url));
  const currentPage=Math.min(page,Math.max(0,Math.ceil(results.length/RESULT_PAGE_SIZE)-1));
  return {...jr,rows:results.slice(currentPage*RESULT_PAGE_SIZE,(currentPage+1)*RESULT_PAGE_SIZE),totalMatching:results.length,page:currentPage};
}
export function summarizeStats(job,counts,{activeTasks=0,duration=0,aiCalls=0,inputTokens=0,outputTokens=0,aiEvaluated=0,upcoming=0,discoveredEvents=0,discoveredSites=0,keywordQualified=0,keywordOnly=0}={}){
  const state=job.state==="cancelled"?"cancelled":job.state==="paused"&&counts.waiting?"paused":counts.waiting?(activeTasks?"running":"queued"):counts.failed?"complete with errors":"complete";
  const completed=counts.organizer+counts.notOrganizer+counts.unverified+counts.failed;
  const inputPrice=Number(process.env.AI_INPUT_USD_PER_MILLION),outputPrice=Number(process.env.AI_OUTPUT_USD_PER_MILLION);
  const hasPrice=Boolean(process.env.AI_INPUT_USD_PER_MILLION&&process.env.AI_OUTPUT_USD_PER_MILLION)&&Number.isFinite(inputPrice)&&Number.isFinite(outputPrice)&&inputPrice>=0&&outputPrice>=0;
  const costUsd=aiCalls===0?0:hasPrice&&(inputTokens||outputTokens)?(inputTokens*inputPrice+outputTokens*outputPrice)/1e6:null;
  return {counts,state,metrics:{costUsd,costPerQualified:costUsd!==null&&counts.organizer?costUsd/counts.organizer:null,escalationRate:completed?aiEvaluated/completed:0,averageMs:completed?Math.round(duration/completed):0,aiCalls,inputTokens,outputTokens,aiEvaluated,upcoming,discoveredEvents,discoveredSites,keywordQualified,keywordOnly,verifiedLeads:counts.organizer+keywordOnly,etaSeconds:counts.waiting&&completed?Math.round(duration/completed*counts.waiting/1000):null}};
}
export function summarize(job,rows) {
  const counts={organizer:0,notOrganizer:0,unverified:0,failed:0,waiting:0,cancelled:0};
  let activeTasks=0,duration=0,aiCalls=0,upcoming=0,inputTokens=0,outputTokens=0,aiEvaluated=0,discoveredEvents=0,discoveredSites=0,keywordQualified=0,keywordOnlyCount=0;
  for(const row of rows) {
    const l=label(row);
    if(row.status==="running")activeTasks++;
    counts[({TRUE:"organizer",FALSE:"notOrganizer",NULL:"unverified",FAILED:"failed",CANCELLED:"cancelled"})[l] || "waiting"]++;
    if(row.r){duration+=row.r.durationMs||0;aiCalls+=row.r.ai?.calls||0;inputTokens+=row.r.ai?.inputTokens||0;outputTokens+=row.r.ai?.outputTokens||0;aiEvaluated+=row.r.ai?.calls?1:0;upcoming+=row.r.upcomingEvents?.length||0;if(row.status==="done"){keywordQualified+=Number(keywordMatched(row));keywordOnlyCount+=Number(keywordOnly(row));const discovered=getDiscoveredEvents(row.r);discoveredEvents+=discovered.length;discoveredSites+=Number(discovered.length>0);}}
  }
  return summarizeStats(job,counts,{activeTasks,duration,aiCalls,inputTokens,outputTokens,aiEvaluated,upcoming,discoveredEvents,discoveredSites,keywordQualified,keywordOnly:keywordOnlyCount});
}
const fieldNames=Object.fromEntries(FIELDS);
const describeDiscovered=items=>Array.isArray(items)?items.map(e=>[e.name,e.date,eventStatusLabel(e),e.venue,e.eventCity,e.eventRegion,e.eventCountry,e.ownershipVerified===true?'Ownership verified':'Organiser ownership needs review',e.source].filter(Boolean).join(' | ')).join('\n'):'';
const describeRole=items=>Array.isArray(items)?items.map(e=>[e.role,e.excerpt,e.url].filter(Boolean).join(" · ")).join("\n"):items;
function readableField(result,key){
  if(key!=="events")return result?.fields?.[key];
  let events=result?.upcomingEvents;
  if(!events?.length){try{events=JSON.parse(result?.fields?.events||"[]");}catch{return result?.fields?.events;}}
  return Array.isArray(events)?events.map(e=>[e.name,e.date,e.endDate,e.venue,e.eventCity,e.eventRegion,e.eventCountry,e.website,e.source].filter(Boolean).join(" · ")).join("\n"):"";
}
export function downloadTable(jr,kind){
  const {head,rows}=exportRows(jr,kind);
  const names={...fieldNames,url:"Submitted website",classification:"Classification",country:"Office country",city:"Office city",state:"Office state",icp_score:"ICP score",source_urls:"Source pages",evidence:"Supporting evidence",missing_fields:"Missing fields",data_quality:"Extraction coverage",sales_stage:"Sales stage",category:"Failure category",discovered_events:"Discovered events (ownership status)",review_priority:"Review priority (not confidence)",review_reasons:"Review priority signals",event_name:"Event name",event_timing:"Timing / published status",event_field_sources:"Event field sources",reported_organiser:"Reported organiser (verify before outreach)",ownership_status:"Organiser ownership",event_categories:"Event categories",qualification_status:"Lead qualification",matched_keywords:"Matched event keywords",keyword_sources:"Keyword source pages",keyword_evidence:"Keyword evidence",ml_score:"Offline ML model score (not ownership confidence)",ml_review:"Offline ML review suggestion"};
  return {head:head.map(k=>names[k]||k[0].toUpperCase()+k.slice(1)),rows};
}
const qualificationText=row=>label(row)==="TRUE"?"Confirmed organiser":keywordMatched(row)?"Keyword-qualified; ownership not verified":"Not qualified";
const keywordFields=row=>[qualificationText(row),row.r?.keywordQualification?.matches?.map(m=>m.keyword).join(", "),row.r?.keywordQualification?.matches?.map(m=>m.source).filter(Boolean).join("\n"),row.r?.keywordQualification?.matches?.map(m=>m.keyword+" | "+m.excerpt).join("\n")];
const cell=v=>{v=typeof v==="object"&&v!==null?JSON.stringify(v):String(v??"");return /^[=+\-@\t\r]/.test(v)?"'"+v:v;};
export function exportRows(jr,kind) {
  const fields=jr.job.fields?.length?jr.job.fields:FIELDS.map(x=>x[0]);
  if(kind==="ranked")return {head:RANKED_HEAD,rows:rankedRows(jr.rows.filter(r=>r.status==="done"||r.status==="failed")).map(r=>r.map(cell))};
  if(kind==='event_leads')return {head:['url','company','classification','event_name','event_date','event_end','event_timing','event_categories','event_venue','event_city','event_region','event_country','reported_organiser','ownership_status','event_website','event_source','event_field_sources'],rows:jr.rows.filter(r=>r.status==='done').flatMap(r=>getDiscoveredEvents(r.r).map(e=>[r.url,r.r?.fields?.company,({TRUE:'Verified organiser',FALSE:'Not an organiser',NULL:'Needs review'})[label(r)],e.name,e.date,e.endDate,eventStatusLabel(e),(Array.isArray(e.categories)?e.categories:[]).join(', '),e.venue,e.eventCity,e.eventRegion,e.eventCountry,e.organizer,e.ownershipVerified?'Verified':'Needs ownership review',e.website,e.source,["Default: "+e.source,...Object.entries(e.fieldSources||{}).map(([key,value])=>key+': '+value)].join(' | ')].map(cell)))};
  if(kind==="failed")return {head:["url","error","category","attempts"],rows:jr.rows.filter(r=>r.status==="failed").map(r=>[r.url,sanitizeRankedNotes(r.error,"Site could not be read."),r.r?.errorCategory||"",r.attempts].map(cell))};
  if(kind==="unverified")return {head:["url","reason","company","organiser","email","phone","source_urls","evidence","discovered_events","review_priority","review_reasons","qualification_status","matched_keywords","keyword_sources","keyword_evidence","ml_score","ml_review"],rows:jr.rows.filter(r=>label(r)==="NULL").sort((a,b)=>priorityScore(b)-priorityScore(a)).map(r=>[r.url,sanitizeRankedNotes(r.r.reason),r.r.fields?.company,r.r.fields?.organiser,r.r.fields?.email,r.r.fields?.phone,r.r.evidence?.pages?.join("\n"),describeRole(r.r.evidence?.role),describeDiscovered(getDiscoveredEvents(r.r)),r.r?.reviewPriority?.score,r.r?.reviewPriority?.signals?.map(s=>s.reason).join("; "),...keywordFields(r),r.r?.mlReview?.score??"",r.r?.mlReview?.qualified?"Ownership review suggested":""].map(cell))};
  return {head:["url","classification",...fields,"reason","confidence","icp_score","source_urls","evidence","missing_fields","data_quality","attempts","error","sales_stage","discovered_events","review_priority","review_reasons","qualification_status","matched_keywords","keyword_sources","keyword_evidence","ml_score","ml_review"],rows:jr.rows.filter(r=>kind==="all"||kind==="qualified_leads"&&qualifiedLead(r)||kind==="keyword_leads"&&keywordOnly(r)||kind==="organizers"&&label(r)==="TRUE").map(r=>[r.url,({TRUE:"Verified organiser",FALSE:"Not an organiser",NULL:"Needs review",FAILED:"Failed",QUEUED:"Queued",RETRY:"Waiting to retry",RUNNING:"Scanning",CANCELLED:"Cancelled"})[label(r)]||label(r),...fields.map(k=>readableField(r.r,k)),sanitizeRankedNotes(r.r?.reason),r.r?.confidence,r.r?.score,r.r?.evidence?.pages?.join("\n"),describeRole(r.r?.evidence?.role),r.r?.missing?.map(k=>fieldNames[k]||k).join(", "),coverageRecord(r.r)?[
    "Read "+r.r.dataQuality.readPages+" page(s)",r.r.dataQuality.failedPages+" failed page(s)",
    r.r.dataQuality.notFound.length?"Not found: "+r.r.dataQuality.notFound.map(k=>fieldNames[k]||k).join(", "):"",
    r.r.dataQuality.incomplete.length?"Incomplete crawl: "+r.r.dataQuality.incomplete.map(k=>fieldNames[k]||k).join(", "):"",
    r.r.dataQuality.notApplicable.length?"Not applicable: "+r.r.dataQuality.notApplicable.map(k=>fieldNames[k]||k).join(", "):""
  ].filter(Boolean).join(" | "):"",r.attempts,sanitizeRankedNotes(r.error),label(r)==="TRUE"?r.r?.stage||"New":"",describeDiscovered(getDiscoveredEvents(r.r)),r.r?.reviewPriority?.score,r.r?.reviewPriority?.signals?.map(s=>s.reason).join("; "),...keywordFields(r),r.r?.mlReview?.score??"",r.r?.mlReview?.qualified?"Ownership review suggested":""].map(cell))};
}
