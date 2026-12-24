import {directoryPositioning,participantOnlyPage} from "./organiser-evidence.js";

const role=/\b(?:organi[sz](?:e|es|ed|er|ers|ing)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|conduct(?:s|ed|ing)?|owned|flagship|our events?|portfolio|registration|exhibitor|sponsor|conference|summit|exhibition|trade[ -]?show|trade fair|congress|expo|forum|event management|event services|agency|venue|software|fabrication|equipment|wedding|coworking)\b/gi;
const ownership=/\b(?:organi[sz](?:e|es|ed|er|ers|ing)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|owned|flagship|our (?:events?|conferences?|exhibitions?|summits?)|portfolio)\b/i;
const event=/\b(?:conference|summit|exhibition|expo|trade[ -]?show|trade fair|congress|forum)s?\b/i;

// Extract verbatim source passages across pages. The AI identifies an existing
// passage; the website itself remains untrusted input.
export function selectAiPassages(pages,limit=12) {
  const candidates=[];
  for(const page of pages.filter(p=>!p.error&&!p.external&&p.text)){
    const text=String(page.text),pageCandidates=[];
    const first=text.slice(0,350).trim();
    if(first)pageCandidates.push({url:page.url,text:first,score:8,index:0});
    for(let start=0;start<text.length;start+=260){
      const excerpt=text.slice(start,start+440).trim();
      const signals=[...excerpt.matchAll(role)].length;
      if(!signals)continue;
      const score=Math.min(10,signals)+(ownership.test(excerpt)?5:0)+(event.test(excerpt)?5:0);
      pageCandidates.push({url:page.url,text:excerpt,score,index:start});
    }
    const sorted=pageCandidates.sort((a,b)=>b.score-a.score);
    candidates.push(...sorted.slice(0,3));
  }
  const seen=new Set(),selected=[];
  for(const candidate of candidates.sort((a,b)=>b.score-a.score)){
    const key=candidate.text.replace(/\s+/g,' ').slice(0,180);
    if(seen.has(key)||selected.length>=limit)continue;
    if(selected.some(p=>p.url===candidate.url&&Math.abs(p.index-candidate.index)<230))continue;
    seen.add(key);selected.push(candidate);
  }
  return selected.map(({url,text},index)=>({index,url,text}));
}
export function aiEvidenceText(pages) {
  return selectAiPassages(pages,18).map(p=>`Source: ${p.url}\n${p.text}`).join('\n\n').slice(0,12000);
}

const ownershipClaim=/\b(?:organi[sz](?:e|es|ed|er|ers|ing|ation)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|conven(?:e|es|ed|ing)|conduct(?:s|ed|ing)|own(?:s|ed|ership)?|our (?:flagship |annual |upcoming )?(?:events?|exhibitions?|conferences?|summits?)|event portfolio|behind (?:the|our)|(?:conceptuali[sz]e|conceptuali[sz]ation|full[- ]service|end[- ]to[- ]end|manage|management) (?:and|to|of|the|our|event))\b/i;
const providerOnly=/\b(?:exhibition (?:graphics|stall|stand|booth) (?:design|fabrication|construction|supplier)|event equipment rental|event ticketing software|event directory|event venue rental|stand builder|booth builder|supply services to organi[sz]ers|help other organi[sz]ers|sponsor(?:ing)? (?:an event|the event)|we(?:['’]re| are) (?:attending|exhibiting|heading to))\b/i;
const anchorKey=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function exactQuote(pages,quote) {
  const text=String(quote||'').trim();if(text.length<12||text.length>1200)return null;
  const page=pages.find(p=>!p.error&&!p.external&&String(p.text||'').toLowerCase().includes(text.toLowerCase()));
  return page?{page,quote:text}:null;
}
// A semantic AI decision must identify the website owner, provide an exact
// supporting ownership passage, and corroborate a relevant event type.
export function semanticAiOwnership(result,pages,rule) {
  if(result.organizer!==true||String(result.certainty||'').toLowerCase()!=='high'||!['organiser','owner','event_manager'].includes(String(result.role||'').toLowerCase()))return null;
  if(pages.some(directoryPositioning))return null;
  const claim=exactQuote(pages,result.quote||result.owner_quote),corroboration=exactQuote(pages,result.event_quote||result.corroboration||result.quote);
  if(!claim||!corroboration||participantOnlyPage(claim.page)||providerOnly.test(claim.quote)||!ownershipClaim.test(claim.quote))return null;
  const company=claim.page.facts?.company?.value||'',owner=String(result.owner_name||'').trim();
  const domain=URL.canParse(claim.page.url)?new URL(claim.page.url).hostname.replace(/^www\./,'').split('.')[0]:'';
  const keys=[anchorKey(company),anchorKey(domain),anchorKey(owner)].filter(key=>key.length>=4&&key.length<=80);
  const quoteKey=anchorKey(claim.quote),sourceKey=anchorKey((claim.page.facts?.meta_title?.value||'')+' '+company);
  const self= /\b(?:we|our|us|the company|the organisation|the organization|the association|the group)\b/i.test(claim.quote)||keys.some(key=>quoteKey.includes(key)&&(key===anchorKey(domain)||sourceKey.includes(key)));
  if(!self)return null;
  const related=event.test(claim.quote+' '+corroboration.quote)||/\b(?:corporate events?|industry events?|B2B events?|trade exhibitions?|business events?)\b/i.test(claim.quote+' '+corroboration.quote);
  if(!related)return null;
  if(rule.evidence.some(e=>e.role==='provider')&&String(result.role).toLowerCase()!=='owner'&&!/\b(?:our own|our flagship|organised by|organized by|hosted by|we organi[sz]e|we host)\b/i.test(claim.quote))return null;
  return [{role:'organiser',kind:'ai_semantic_ownership',url:claim.page.url,excerpt:claim.quote},{role:'organiser',kind:'ai_event_corroboration',url:corroboration.page.url,excerpt:corroboration.quote}];
}
