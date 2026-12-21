// Screening pipeline: fetch once, extract facts, then evaluate the stored evidence.
import { screenCrawl } from "./screen-crawl.js";
import { pageEvidence, combineEvidence, eventCategory } from "./evidence.js";
import { decide, RULESET_VERSION } from "./decide.js";
import { volumeScore } from "./qualify.js";
import { classifyWithAi, aiConfigured } from "./screen-ai.js";
import { FIELDS } from "./screen-shared.js";
export { FIELDS };
export async function evaluateEvidence(pages, {conditions="",fields=[],mode="hybrid",aiFn=aiConfigured()?classifyWithAi:undefined,now=new Date()}={}) {
  const own=pages.filter(p=>!p.external&&!p.error);
  if (!own.length) return {failed:true,error:pages[0]?.error || "Site could not be read",errorCategory:pages[0]?.errorCategory || "network",pageEvidence:pages};
  const combined=combineEvidence(pages);
  const d=await decide({url:own[0].url,conditions,fields,pages,mode,aiFn});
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
  if (d.organizer === null && own.every(p => !String(p.text || "").trim())) d.reason = "Website responded, but no readable text was available.";

  const want=fields.length?fields:FIELDS.map(x=>x[0]);
  const missing=want.filter(k=>!combined.fields[k] || (k==="events" && combined.upcoming.length===0));
  const score=volumeScore({upcomingCount:combined.upcoming.length,eventPages:own.filter(p=>p.events.some(e=>e.owned)).length,events:combined.events,ok:own.length,total:pages.filter(p=>!p.external).length});
  return {...d,fields:combined.fields,fieldSources:combined.sources,missing,events:combined.events,upcomingEvents:combined.upcoming,upcoming:combined.upcoming[0] || null,score:score.score,scoreParts:score.parts,ruleset:RULESET_VERSION,evidence:{pages:own.map(p=>p.url),external:pages.filter(p=>p.external).map(p=>({url:p.url,error:p.error})),role:d.evidence},pageEvidence:pages,evaluatedAt:now.toISOString()};
}
export async function jobScan(url,{depth=1,render=true,fetchPage,renderPage,...options}={}) {
  const start=Date.now();
  const crawled=await screenCrawl(url,{depth,renderEnabled:render,fetchPage,renderPage});
  const pages=crawled.pages.map(p=>pageEvidence(p,{external:p.external}));
  const result=await evaluateEvidence(pages,options);
  return {...result,rendered:crawled.rendered,durationMs:Date.now()-start,depth};
}
