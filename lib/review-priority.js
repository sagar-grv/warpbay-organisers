// Triage aid only. A high score never changes organiser classification.
import {directoryPositioning,participantOnlyPage} from './organiser-evidence.js';
const event=/\b(?:conferences?|exhibitions?|expos?|summits?|trade[- ]?shows?|trade fairs?|congress(?:es)?|industry forums?|(?:business|industry|leadership) awards)\b/i;
const action=/\b(?:register now|registration|book your pass|book your spot|get your pass|exhibitor list|sponsor|call for speakers|why exhibit|why visit)\b/i;
const ownClaim=/\b(?:we|our (?:company|team|group|association|events?))\b.{0,90}\b(?:organi[sz]\w*|host\w*|produc\w*|deliver\w*|conven\w*)\b.{0,100}\b(?:conferences?|exhibitions?|summits?|trade shows?|business events?|corporate events?|events?)\b/i;
const firm=/\b(?:event organi[sz]ers?|event management company|event production|conference management|MICE company)\b/i;
const meta=p=>`${p.facts?.meta_title?.value||''} ${p.facts?.meta_description?.value||''}`;
export function reviewPriority(pages,result){
 if(result.organizer!==null)return null;
 const own=(pages||[]).filter(p=>!p.error&&!p.external&&p.url), signals=[];
 let score=0;const add=(weight,reason,p)=>{if(!p)return;score+=weight;signals.push({reason,source:p.url,weight});};
 add(30,'Possible first-party delivery statement',own.find(p=>ownClaim.test(p.text||'')));
 add(24,'Event record has ownership signals',own.find(p=>p.events?.some(e=>e.owned)));
 add(20,'A relevant dated event was found',own.find(p=>p.events?.some(e=>e.date&&event.test(e.name||''))));
 add(14,'Relevant event in website metadata',own.find(p=>event.test(meta(p))));
 add(12,'Event management business positioning',own.find(p=>firm.test(meta(p))));
 add(10,'Event date and registration or participation signals',own.find(p=>event.test(p.text||'')&&action.test(p.text||'')&&/\b20\d{2}\b/.test(p.text||'')));
 add(-25,'Directory or listing evidence',own.find(directoryPositioning));
 const provider=result.evidence?.find?.(e=>e.role==='provider');if(provider)add(-15,'Service-provider evidence conflicts with organiser status',{url:provider.url});
 if(own.length&&own.every(participantOnlyPage))add(-15,'Only participation evidence was found',own[0]);
 if(result.ai?.reviewRequired&&result.ai?.suggestion===true)add(25,'AI suggested ownership; human verification required',{url:result.evidence?.find?.(e=>e.kind==='ai_review_suggestion')?.url||own[0]?.url});
 score=Math.max(0,Math.min(100,score));
 return {score,band:score>=30?'high':score>=15?'medium':'low',signals,version:'triage-v1'};
}
