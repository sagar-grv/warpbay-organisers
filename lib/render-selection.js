// Pure selection/quality gate for the HTTP-first crawler. Blood only handles
// self-contained inline JavaScript. Network-dependent pages retain Chromium.
import * as cheerio from "cheerio";
import {pageEvidence,combineEvidence,eventKey} from "./evidence.js";
import {classifyRole} from "./decide.js";
import {keywordQualification} from "./keyword-qualification.js";

const executable=s=>/^(?:|module|text\/(?:java|ecma)script|application\/(?:java|ecma)script)$/i.test(s.trim());
export function renderingProfile(html){
  const $=cheerio.load(html||"");
  const allScripts=$("script").toArray();
  const scripts=allScripts.filter(el=>executable($(el).attr("type")||""));
  const handler=$("*").toArray().some(el=>Object.keys(el.attribs||{}).some(k=>/^on[a-z]+$/i.test(k)));
  const inline=scripts.some(el=>!$(el).attr("src")&&$(el).text().trim())||handler;
  const dependency=scripts.some(el=>$(el).attr("src")||/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(|\bserviceWorker\b|\bimport\s*(?:\(|["']|[^;]+\s+from)|\.src\s*=|\.open\s*\(/i.test($(el).text()))||$("iframe[src],meta[http-equiv=refresh]").length>0;
  const unknownScript=allScripts.some(el=>!executable($(el).attr("type")||"")&&!/^(?:application\/(?:ld\+json|json)|importmap)$/i.test(($(el).attr("type")||"").trim()));
  $("script,style,noscript,svg,iframe").remove();
  const length=$("body").text().replace(/\s+/g," ").trim().length;
  const shell=$("#root,#__next,app-root,[data-reactroot]").length>0||scripts.some(el=>$(el).attr("type")==="module");
  const old=length<150||length<=650&&shell&&!(($("main").text()||"").trim().length>120);
  return {length,inline,dependency,old,eligible:inline&&!dependency&&(old||shell),
    // If nothing can execute or navigate, re-rendering the same parsed HTML
    // cannot create new evidence; skip static/short pages.
    staticOnly:!scripts.length&&!inline&&!dependency&&!unknownScript};
}
const protectedKeys=["company","organiser","email","phone","address","description","city","state","country","event","event_date","event_end","event_venue","event_city","event_region","event_country","event_website"];
function snapshot(record){
  const p=pageEvidence(record),c=combineEvidence([p]),d=classifyRole([p]);
  return {p,fields:c.fields,role:d.organizer,keywords:keywordQualification([p]).matches.map(x=>x.keyword),events:p.events||[]};
}
function preservesEvents(before,after){
  return before.every(e=>after.some(n=>eventKey(e)===eventKey(n)&&(!e.owned||n.owned)&&(!e.categories||e.categories.every(k=>n.categories?.includes(k)))&&["endDate","venue","eventCity","eventRegion","eventCountry","organizer","eventStatus"].every(k=>!e[k]||e[k]===n[k])));
}
// Preserve explicit role and extracted evidence; dimension gains, not a larger
// boilerplate count, allow metadata-only and dense JavaScript shell recovery.
export function acceptBloodEvidence(raw,rendered){
  if(!rendered?.ok||rendered.url!==raw.url||!rendered.html)return false;
  const before=snapshot(raw),after=snapshot(rendered);
  if(before.role!==null&&before.role!==after.role)return false;
  if(protectedKeys.some(k=>before.fields[k]&&before.fields[k]!==after.fields[k]))return false;
  if(!preservesEvents(before.events,after.events))return false;
  if(before.keywords.some(k=>!after.keywords.includes(k)))return false;
  return before.role===null&&after.role!==null||protectedKeys.some(k=>!before.fields[k]&&after.fields[k])||
    after.events.length>before.events.length||after.keywords.length>before.keywords.length;
}
