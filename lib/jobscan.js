// Screening pipeline: fetch once, extract facts, then evaluate the stored evidence.
import { screenCrawl,expandInternalCrawl } from "./screen-crawl.js";
import { pageEvidence, combineEvidence, projectEvents, eventCategory, eventDateTiming, explicitEventDates, mergeEventRecords, eventKey } from "./evidence.js";
import { decide, RULESET_VERSION } from "./decide.js";
import {OWNERSHIP_SCOPE_VERSION} from "./ownership-scope.js";
import { volumeScore } from "./qualify.js";
import { classifyWithAi, aiConfigured, extractWithEnsemble, llmFirstEnabled } from "./screen-ai.js";
import { buildEvidence, decisionFromExtraction, blockedExtraction, parkedExtraction, deterministicExtraction } from "./llm-extract.js";
import { FIELDS, extractionQuality } from "./screen-shared.js";
import {hasRecallSignals} from "./organiser-evidence.js";
import {reviewPriority} from "./review-priority.js";
import {keywordQualification} from "./keyword-qualification.js";
import {mlReview} from "./ml-review.js";
import {canRecoverWithCrawlee,recoverWithCrawlee} from "./crawlee-fallback.js";
export { FIELDS };
function landingEvent(page,now) {
  const title=page?.facts?.meta_title?.value||"",description=page?.facts?.meta_description?.value||"";
  const parts=title.split(/\s*\|\s*/);
  const eventPart=parts.findIndex(part=>eventCategory(part).some(c=>c!=="Other"));
  if(eventPart<0)return null;
  const name=parts.slice(0,eventPart+1).join(" | ").slice(0,180);
  const meta=title+" "+description,years=[...new Set(meta.match(/\b20\d{2}\b/g)||[])];
  if(years.length!==1)return null;
  const year=years[0],months="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const dayMonth=meta.match(new RegExp("\\b(\\d{1,2})(?:[–—-]\\d{1,2})?\\s+("+months+")\\b","i"));
  const monthDay=meta.match(new RegExp("\\b("+months+")\\s+(\\d{1,2})(?:[–—-]\\d{1,2})?\\b","i"));
  const explicit=explicitEventDates(meta);
  const date=explicit.date|| (dayMonth?`${dayMonth[1]} ${dayMonth[2]} ${year}`:monthDay?`${monthDay[2]} ${monthDay[1]} ${year}`:year);
  return {name,date,endDate:explicit.endDate,venue:"",eventCity:"",eventCountry:"",website:page.url,organizer:"",owned:true,categories:eventCategory(name),timing:eventDateTiming(date,now),source:page.url};
}

export async function evaluateEvidence(pages, {conditions="",fields=[],mode="hybrid",aiFn=aiConfigured()?classifyWithAi:undefined,extractFn,now=new Date(),submittedUrl=""}={}) {
  const own=pages.filter(p=>!p.external&&!p.error);
  const want=fields.length?fields:FIELDS.map(x=>x[0]);
  const ownershipScopeComplete=own.length>0&&own.every(p=>p.ownershipScopeVersion===OWNERSHIP_SCOPE_VERSION);
  // LLM-first core: mode "ai", or hybrid with SCREEN_LLM_FIRST=1, or an
  // injected extractFn (tests). Rules mode is unchanged.
  const llmFirst = mode!=="rules" && (mode==="ai" || llmFirstEnabled() || Boolean(extractFn));
  if (!own.length) {
    const redirect=pages.find(p=>p.external&&!p.error);
    if(redirect&&llmFirst){
      // Redirect to another domain = low-score ranked row, not manual queue.
      const note="Website redirected to a different domain; ranked low.";
      const extraction={...blockedExtraction(submittedUrl||redirect.url,note)};
      return {organizer:false,needsVerification:false,reason:note,confidence:90,extraction,fields:{website:redirect.url},fieldSources:{website:redirect.url},events:[],upcomingEvents:[],discoveredEvents:[],evidence:{role:[],pages:[],external:[{url:redirect.url}]},pageEvidence:pages,ruleset:RULESET_VERSION,engine:"llm-first",score:extraction.score,dataQuality:extractionQuality({requested:want,pages,fields:{website:redirect.url},events:[],upcoming:[],ownership:false})};
    }
    if(redirect)return {organizer:null,reason:"Website redirected to a different domain; review its ownership.",confidence:0,fields:{website:redirect.url},fieldSources:{website:redirect.url},events:[],upcomingEvents:[],evidence:{role:[],pages:[],external:[{url:redirect.url}]},pageEvidence:pages,ruleset:RULESET_VERSION,dataQuality:extractionQuality({requested:want,pages,fields:{website:redirect.url},events:[],upcoming:[],ownership:null})};
    const failure=pages.find(p=>p.errorCategory!=="dns")||pages[0];
    const error=failure?.error || "Site could not be read";
    // Blocked/dead in LLM-first mode = low-score ranked row, not manual queue.
    if(llmFirst) return {organizer:false,needsVerification:false,confidence:90,reason:error,extraction:blockedExtraction(submittedUrl||failure?.url||"","Site could not be read."),fields:{website:failure?.url||""},fieldSources:{},events:[],upcomingEvents:[],discoveredEvents:[],evidence:{role:[],pages:[],external:[]},pageEvidence:pages,ruleset:RULESET_VERSION,engine:"llm-first",score:5,dataQuality:extractionQuality({requested:want,pages,fields:{},events:[],upcoming:[],ownership:false})};
    return {failed:true,error,errorCategory:failure?.errorCategory || "network",pageEvidence:pages,dataQuality:extractionQuality({requested:want,pages,fields:{},events:[],upcoming:[],ownership:null})};
  }
  const combined=combineEvidence(pages);
  // Retain event records even when the website owner is unknown. They are
  // evidence for event discovery, not proof of organiser identity.
  const discovered=[];
  for(const page of own){
    const candidates=[...(page.events||[])];
    const title=page.facts?.meta_title?.value||"";
    const text=page.text||"";
    if(/register now|get your pass|book your pass|book your spot|visitor registration/i.test(text)&&!/(?:calendar|directory|event listings|find events|home page)/i.test(title)){
      const landing=landingEvent(page,now);
      if(landing)candidates.push({...landing,owned:false});
    }
    for(const event of candidates){
      if(!event.name||!event.date||!event.source)continue;
      discovered.push(event);
    }
  }
  let d, extraction=null, aiUsage=null;
  if(llmFirst){
    const evidence=buildEvidence(pages);
    const parked=evidence.readable?parkedExtraction(own[0].url,evidence.text):null;
    if(parked){
      extraction=parked;
      d={organizer:false,confidence:95,reason:parked.notes,evidence:[],engine:"llm-first",ai:{calls:0,skipped:"parked"}};
    } else if(!evidence.readable){
      extraction=blockedExtraction(own[0].url,"Website responded, but no readable text was available.");
      d={organizer:false,confidence:90,reason:extraction.notes,evidence:[],engine:"llm-first"};
    } else {
      try{
        const out=await extractWithEnsemble({url:own[0].url,evidence,conditions,extractFn});
        extraction=out.extraction; aiUsage=out.usage;
        const verdict=decisionFromExtraction(extraction);
        d={organizer:verdict.organizer,confidence:verdict.confidence,reason:verdict.reason,needsVerification:verdict.needsVerification,engine:"llm-first",evidence:extraction.evidence_quote?[{role:verdict.organizer===true?"organiser":verdict.organizer===false?"provider":"uncertain",url:own[0].url,excerpt:extraction.evidence_quote,kind:"llm_evidence"}]:[],ai:{calls:aiUsage.calls,inputTokens:aiUsage.inputTokens,outputTokens:aiUsage.outputTokens,providers:aiUsage.providers}};
        // LLM fields win over scraper facts where present (validated contacts).
        const set=(k,v)=>{if(v){combined.fields[k]=v;combined.sources[k]=own[0].url;}};
        set("company",extraction.company_name); set("organiser",extraction.organizer_name);
        set("email",extraction.emails[0]); set("phone",extraction.phones[0]);
        set("address",extraction.address); set("city",extraction.city);
        set("state",extraction.state); set("country",extraction.country);
      }catch(error){
        // All providers failed: deterministic clean ranked row from the rules
        // verdict + scraped fields. Never error text in reason/notes, never
        // organizer null (undecided ranks low as Not checked 35).
        const rules=await decide({url:own[0].url,conditions,fields,pages,mode:"rules",aiFn:undefined});
        extraction=deterministicExtraction({url:own[0].url,organizer:rules.organizer,reason:rules.reason,fields:{...combined.fields,description:combined.fields.description||evidence.text.slice(0,2000)}});
        const usage=error.usage||{};
        d={...rules,organizer:rules.organizer===null?false:rules.organizer,confidence:rules.organizer===true?72:rules.organizer===false?75:65,needsVerification:false,engine:"llm-first",ai:{calls:usage.calls||0,inputTokens:usage.inputTokens||0,outputTokens:usage.outputTokens||0,providers:usage.providers||[],failed:true},reason:extraction.notes};
      }
    }
  } else {
    d=await decide({url:own[0].url,conditions,fields,pages,mode,aiFn});
  }
  if (d.organizer === true && !combined.fields.organiser) {
    const attribution = d.evidence.find(e => e.role === "organiser" && e.name);
    if (attribution) {
      combined.fields.organiser = attribution.name;
      combined.sources.organiser = attribution.url;
      const sourcePage = own.find(p => p.url === attribution.url);
      const categories = eventCategory(sourcePage?.facts?.meta_title?.value || "").filter(category => category !== "Other");
      if (!combined.fields.event_category && categories.length) {
        combined.fields.event_category = categories.join(", ");
        combined.sources.event_category = attribution.url;
      }
    }
  }
  if (d.organizer === true) {
    const landing=d.evidence.find(e=>["event_landing","event_edition","official_named_edition","official_event_identity"].includes(e.kind));
    const source=landing&&own.find(p=>p.url===landing.url);
    const categories=eventCategory(source?.facts?.meta_title?.value||"").filter(category=>category!=="Other");
    if(categories.length&&!combined.fields.event_category){combined.fields.event_category=categories.join(", ");combined.sources.event_category=landing.url;}
    if(source&&!combined.events.some(e=>e.source===source.url)){
      const event=landingEvent(source,now);
      if(event){
        combined.events.push(event);
        combined.upcoming=projectEvents(combined.events,combined.fields,combined.sources);
      }
    }
  }
  if (d.organizer === null && own.every(p => !String(p.text || "").trim())) d.reason = "Website responded, but no readable text was available.";

  // Keep discovery separate from confirmed company projections; a keyword,
  // directory listing or uncertain role does not make the event the site's own.
  const combinedKeys=new Set(combined.events.map(eventKey));
  const discoveredEvents=mergeEventRecords([...discovered,...combined.events.filter(event=>event.date)]).map(event=>({...event,ownershipVerified:Boolean(combinedKeys.has(eventKey(event))&&event.owned&&d.organizer===true)}));
  if(d.organizer!==true){
    for(const key of ["events","event","event_date","event_end","event_venue","event_city","event_region","event_country","event_website","event_source","event_history","event_category"]){delete combined.fields[key];delete combined.sources[key];}
    if(!extraction){delete combined.fields.organiser;delete combined.sources.organiser;}
    combined.events=[];combined.upcoming=[];
  }
  const dataQuality=extractionQuality({requested:want,pages,fields:combined.fields,events:discoveredEvents,upcoming:combined.upcoming,ownership:d.organizer});
  const missing=[...dataQuality.notFound,...dataQuality.incomplete];
  const score=volumeScore({upcomingCount:combined.upcoming.length,eventPages:new Set(combined.events.map(e=>e.source)).size,events:combined.events,ok:own.length,total:pages.filter(p=>!p.external).length});
  const priority=reviewPriority(pages,d),ml=mlReview(pages,d,priority);
  if(priority&&ml?.qualified){priority.score=Math.min(100,priority.score+15);priority.band=priority.score>=30?'high':priority.score>=15?'medium':'low';priority.signals.push({reason:'Offline ML and source evidence agree; human confirmation required',source:ml.witness[0].source,weight:15});}
  return {...d,...(extraction?{extraction}:{}),ownershipScopeComplete,keywordQualification:keywordQualification(pages),reviewPriority:priority,mlReview:ml,fields:combined.fields,fieldSources:combined.sources,missing,dataQuality,discoveredEvents,events:combined.events,upcomingEvents:combined.upcoming,upcoming:combined.upcoming[0] || null,score:extraction?extraction.score:score.score,scoreParts:score.parts,ruleset:RULESET_VERSION,evidence:{pages:own.map(p=>p.url),external:pages.filter(p=>p.external).map(p=>({url:p.url,error:p.error})),role:d.evidence},pageEvidence:pages,evaluatedAt:now.toISOString()};
}
export async function jobScan(url,{depth=1,render=true,fetchPage,renderPage,bloodPage,sitemapReader,...options}={}) {
  const start=Date.now();
  const crawled=await screenCrawl(url,{depth,renderEnabled:render,fetchPage,renderPage,bloodPage,sitemapReader});
  const pages=crawled.pages.map(p=>pageEvidence(p,{external:p.external,now:options.now}));
  // Establish the deterministic result before invoking any AI. If ownership
  // is still ambiguous, extend only the own-site crawl with promising links.
  let initial=await evaluateEvidence(pages,{...options,mode:"rules"});
  let recoveryPages=0;
  if(depth>=2&&initial.failed&&canRecoverWithCrawlee(crawled.pages)&&Date.now()-start<65000){
    try{
      const recovered=await recoverWithCrawlee(url,{fetchPage});
      if(recovered.some(p=>p.ok&&!p.external)){
        pages.push(...recovered.map(p=>pageEvidence(p,{external:p.external,now:options.now})));
        crawled.pages.push(...recovered);recoveryPages=recovered.length;
        initial=await evaluateEvidence(pages,{...options,mode:"rules"});
      }
    }catch(error){console.warn("Screening recovery unavailable:",error.name);}
  }
  let extraPages=0;
  const evidenceChars=pages.filter(p=>!p.external&&!p.error).reduce((a,p)=>a+String(p.text||"").length,0);
  if(depth>=2&&!recoveryPages&&!initial.failed&&((evidenceChars<2500&&options.mode!=="rules")||initial.organizer!==true&&hasRecallSignals(pages))&&Date.now()-start<100000){
    const extended=await expandInternalCrawl(url,crawled.pages,{fetchPage,sitemapReader,deadline:start+145000});
    const seen=new Set(pages.map(p=>p.url+"|"+p.external));
    for(const record of extended){const evidence=pageEvidence(record,{external:record.external,now:options.now});const key=evidence.url+"|"+evidence.external;if(!seen.has(key)){seen.add(key);pages.push(evidence);extraPages++;}}
  }
  const result=extraPages||options.mode!=="rules"?await evaluateEvidence(pages,{...options,submittedUrl:url}):initial;
  return {...result,rendered:crawled.rendered,renderEngine:crawled.renderEngine||null,durationMs:Date.now()-start,depth,extraPages,recoveryPages};
}
