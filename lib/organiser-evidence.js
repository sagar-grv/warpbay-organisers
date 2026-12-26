import {rootDomain} from './qualify.js';
import {nonOwnerClaim,customerRoleContext,completeOwnerName,editorialPage,roleText} from './ownership-scope.js';

const EVENT='(?:exhibitions?|trade[ -]?shows?|trade fairs?|expos?|conferences?|summits?|congress(?:es)?|forums?|conclaves?|business awards|awards (?:events|ceremonies))';
const eventType=new RegExp('\\b'+EVENT+'\\b','i');
const serviceTail=/^\s+(?:graphics|design|stand|booth|stall|services?|logistics|equipment|staffing|software|marketing|planning|management|fabrication|construction|furniture|display|lighting|venue|video|production)\b/i;
const norm=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const escape=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const exactClip=(text,index,length)=>text.slice(Math.max(0,index-30),index+length+55).trim();

// The registrable website name and explicit business name anchor attribution.
// A company called out on a news page or client portfolio is not its owner.
function identities(page,homepage) {
  if(!page.url||!URL.canParse(page.url))return [];
  const domain=rootDomain(new URL(page.url).hostname).split('.')[0];
  const names=new Set();
  for(const value of [page.facts?.company?.value,homepage?.facts?.company?.value,domain]){
    const key=norm(value);
    if(key.length>=3&&key.length<=80&&!/^(?:www|home|event|events|expo|conference|summit|about|company|the|group)$/.test(key))names.add(key);
  }
  return [...names].sort((a,b)=>b.length-a.length);
}
function aliasPattern(keys) {
  return keys.map(key=>key.split('').map(escape).join('[ .&\\-]*')).join('|');
}

const action='(?:organi[sz](?:e|es|ed|ing)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|conduct(?:s|ed|ing)?|conven(?:e|es|ed|ing)|promot(?:es|ed|ing))';
const modifiers='(?:(?:has|have|had|is|are|was|were|been|also|successfully|proudly|regularly|actively|annually|jointly|previously)\\s+){0,4}';
const nearbyEvent='(?:[\\w&’\'/.-]+\\s+){0,9}'+EVENT;

function namedOwnership(page,homepage) {
  const keys=identities(page,homepage);if(!keys.length||!page.text)return [];
  const text=page.text,aliases=aliasPattern(keys);
  const subject='('+aliases+')';
  const matchers=[
    new RegExp('\\b'+subject+'\\b(?:\\s+(?:Pvt\\.?|Ltd\\.?|Limited|Inc\\.?|Group|Events|India|International|Association|Council|Foundation)){0,3}\\s+'+modifiers+action+'\\s+'+nearbyEvent+'\\b','gi'),
    new RegExp('\\b'+subject+'\\b(?:\\s+(?:Pvt\\.?|Ltd\\.?|Limited|Inc\\.?|Group|Events|India|International|Association|Council|Foundation)){0,3}\\s+is\\s+(?:an?\\s+)?(?:[\\w-]+\\s+){0,4}(?:organi[sz]er|producer|host)\\s+of\\s+'+nearbyEvent+'\\b','gi'),
    new RegExp('\\b'+EVENT+'\\b[^.!?\\n]{0,90}\\b(?:organi[sz]ed|hosted|produced|conducted|promoted)\\s+by\\s+(?:the\\s+)?'+subject+'\\b','gi'),
    new RegExp('\\b(?:organi[sz]ed|hosted|produced|conducted|promoted)\\s+by\\s+(?:the\\s+)?'+subject+'\\b','gi'),
  ];
  const hits=[];
  for(const re of matchers) {
    for(const m of text.matchAll(re)) {
      const before=text.slice(Math.max(0,m.index-125),m.index),after=text.slice(m.index+m[0].length,m.index+m[0].length+100);
      const direct=eventType.test(m[0]);
      if(nonOwnerClaim(text,m))continue;
      if(/\b(?:organi[sz]ed|hosted|produced|conducted|promoted)\s+by\s+/i.test(m[0])&&!completeOwnerName(after))continue;
      if(!direct){
        // A news story about an event is a weak ownership signal for a broad
        // institution. Require a directly adjacent named event, not a nearby
        // conference mention elsewhere in the article.
        if(!eventType.test(before.slice(-55))||/^\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?\b/.test(after)&&!/^\s+(?:was|is|in|on|at|for|with|under|since|this|the|will|has|and)\b/i.test(after))continue;
      }
      if(serviceTail.test(after)||/\bevents?\s+and\s+(?:provide|offer|deliver)/i.test(m[0]))continue;
      const pageTitle=page.facts?.meta_title?.value||"",pageDesc=page.facts?.meta_description?.value||"";
      const institution=/\b(?:university|college|institute of technology|school)\b/i.test((homepage?.facts?.company?.value||"")+" "+(homepage?.facts?.meta_title?.value||""));
      if(institution&&!eventType.test(pageTitle+" "+pageDesc)&&! /\b(?:register now|delegate registration|book your pass|exhibitor registration|become a sponsor|our flagship conferences)\b/i.test(text))continue;
      if(/\b(?:we help|helps?|support(?:s|ing)?|assist(?:s|ing)?|enables?|for)\s+(?:the\s+)?$/i.test(before.slice(-35)))continue;
      // Participation and logistics for somebody else's event are not ownership.
      if(/\b(?:on behalf of|for (?:our|their|the) clients|services for|pavilions at|booths? at|stands? at)\b/i.test(m[0]+after.slice(0,42)))continue;
      hits.push({role:'organiser',url:page.url,kind:'named_ownership',name:m[1]?.trim(),excerpt:exactClip(text,m.index,m[0].length)});
      break;
    }
  }
  return hits;
}

// Explicit first-person production claims and self-conceptualised portfolios.
function selfProduction(page,homepage) {
  const text=String(page.text||'');
  const direct=new RegExp('\\b(?:we|our (?:company|group|team|organisation|organization|association|council|chamber|society))\\s+(?:at [A-Z0-9][\\w& .-]{2,40}?[,]?\\s+(?:are |is )?(?:proud to |speciali[sz]e in )?)?'+modifiers+'(?:'+action+'|speciali[sz]e in organi[sz]ing)\\s+'+nearbyEvent+'\\b','gi');
  const strong=/\b(?:self[ -]conceptuali[sz]ed|self[ -]organi[sz]ed|our own|our flagship|proprietary)\s+(?:international |annual |national |B2B |signature )?(?:exhibitions?|conferences?|summits?|trade[ -]?shows?|trade fairs?|expos?|business events?)\b/gi;
  const hits=[];
  for(const pattern of [direct,strong])for(const m of text.matchAll(pattern)){
    const before=text.slice(Math.max(0,m.index-45),m.index),after=text.slice(m.index+m[0].length,m.index+m[0].length+65);
    if(nonOwnerClaim(text,m)||serviceTail.test(after)||/\b(?:services? for|for our clients|on behalf of|testimonial|our client(?:s)? (?:said|says))\b/i.test(before+m[0]+after))continue;
    const source=exactClip(text,m.index,m[0].length);
    const identity=identities(page,homepage);
    const title=page.facts?.company?.value||homepage?.facts?.company?.value||homepage?.facts?.meta_title?.value||"";
    const first=norm(title.split(/\s+/)[0]);
    if(first.length>=5&&identity.some(key=>key.startsWith(first)))identity.push(first);
    const namedForm=/\bwe at\s+|\bat\s+[^.!?]{2,35},?\s+we\b/i.test(source)&&identity.some(key=>norm(source).includes(key));
    hits.push({role:'organiser',url:page.url,kind:pattern===strong?'owned_portfolio':namedForm?'branded_production':'explicit_production',excerpt:source});break;
  }
  return hits;
}

function declaredOwnership(page) {
  const text=String(page.text||'');
  const role=new RegExp('\\b'+EVENT+'\\s+(?:organi[sz](?:ing|ation)(?:\\s+(?:and|&)\\s+promoting)? company|organi[sz]ers?(?:\\s+(?:and|&)\\s+promoters?)?)\\b','gi');
  const ownRole=/\b(?:as (?:an? )?[\w-]+(?: [\w-]+){0,2} event organi[sz]er|we are (?:an? )?(?:[\w-]+ ){0,3}event organi[sz]er)\b/gi;
  const hits=[];
  for(const m of text.matchAll(role)){
    const before=text.slice(Math.max(0,m.index-100),m.index),after=text.slice(m.index+m[0].length,m.index+m[0].length+70);
    const statement=/\b(?:we are|we have been|is an?|are an?|as an?|certified|professional|leading|international|premier|specialist)\b[^.!?]{0,75}$/i.test(before)||/\b(?:company with|company is|company based)\b/i.test(m[0]+after);
    if(!statement||customerRoleContext(before)||nonOwnerClaim(text,m))continue;
    hits.push({role:'organiser',url:page.url,kind:'declared_ownership',excerpt:exactClip(text,m.index,m[0].length)});break;
  }
  for(const m of text.matchAll(ownRole)){
    if(nonOwnerClaim(text,m))continue;
    const nearby=text.slice(m.index, m.index+m[0].length+170);
    if(!/\bour (?:annual |upcoming |flagship )?(?:summits?|conferences?|exhibitions?|trade[ -]?shows?|trade fairs?|expos?)\b/i.test(nearby))continue;
    hits.push({role:'organiser',url:page.url,kind:'declared_ownership',excerpt:nearby.trim()});break;
  }
  return hits;
}

// Structured event metadata can be self-referential even when the company is
// only attending the event. First-person participation language takes precedence.
export function participantOnlyPage(page) {
  const text=roleText(page);
  const participant=/\bwe(?:['’]re| are) (?:heading to|attending|exhibiting at|sponsoring|participating in|taking part in)\b|\bwe(?:['’]ll| will) (?:be at|have a booth|be exhibiting|be attending|be sponsoring)\b|\bwe (?:exhibit|attend|participate|sponsor) at\b|\b(?:meet|visit|find) us at (?:our|the) booth\b/i.test(text);
  const direct=new RegExp('\\b(?:we|our team)\\s+(?:also\\s+)?(?:organi[sz]e|host|produce|run|convene)\\s+(?:[\\w-]+\\s+){0,4}'+EVENT+'\\b','i').test(text);
  return participant&&!direct;
}

// An event brand may have a different legal organiser. A dedicated event site
// with its title and year, direct registration/space booking, and exhibitor or
// sponsorship participation controls is stronger than general marketing copy.
function eventEdition(page,homepage) {
  if(!page.url||!page.text||!URL.canParse(page.url)||participantOnlyPage(page)||editorialPage(page))return null;
  const title=page.facts?.meta_title?.value||'',description=page.facts?.meta_description?.value||'', meta=title+' '+description;
  if(!title||/\b(?:directory|find events|event listings|event management software|venue rental|hotel|agency|services|stall fabrication|booth design)\b/i.test(title))return null;
  const homeMeta=(homepage?.facts?.meta_title?.value||'')+' '+(homepage?.facts?.meta_description?.value||'');
  const text=page.text;
  if(!eventType.test(meta)&&!eventType.test(text.slice(0,1000)))return null;
  if(!/\b20\d{2}\b/.test(meta+' '+text.slice(0,1000)))return null;
  const admission=/\b(?:visitor (?:pass|registration|enquiry)|delegate (?:pass|registration)|register (?:as a visitor|your interest|to visit|to attend|for the event)|get (?:a |your )?(?:visitor pass|delegate pass|tickets?)|book (?:a |your )?(?:space|stall|booth|stand|pass)|tickets? (?:on sale|available)|registration is open)\b/i.exec(text);
  const participation=/\b(?:exhibitors? (?:profile|enquir(?:y|ies)|registration|list|tariff|manual)|why exhibit|exhibition tariff|become (?:a |an )?(?:sponsor|exhibitor|partner|speaker)|sponsorship (?:opportunities|packages|enquiry)|exhibit with us|exhibitors and sponsors|floor plan|visitor profile)\b/i.exec(text);
  if(!admission||!participation)return null;
  // Avoid a generic corporate site displaying a client's registration link.
  const selfEvent=eventType.test(meta)&&(/\b20\d{2}\b/.test(meta)||eventType.test(title));
  const brandedHome=homepage&&page.url===homepage.url&&eventType.test(homeMeta+' '+text.slice(0,500))&&/\b(?:edition|annual|20\d{2})\b/i.test(meta+' '+text.slice(0,750));
  if(!selfEvent&&!brandedHome)return null;
  return {role:'organiser',url:page.url,kind:'event_edition',excerpt:title+' | '+exactClip(text,admission.index,admission[0].length)+' | '+exactClip(text,participation.index,participation[0].length)};
}

function officialNamedEdition(page,homepage) {
  if(!page.url||!URL.canParse(page.url)||!page.text||participantOnlyPage(page)||editorialPage(page))return null;
  const title=page.facts?.meta_title?.value||"",description=page.facts?.meta_description?.value||"",meta=title+" "+description;
  const text=page.text;
  if(!title||/\b(?:directory|calendar of events|find events|event listings|news|venue rental|service provider|agency|software platform)\b/i.test(title))return null;
  const eventIdentity=eventType.test(meta)||/\b(?:B2B|industry|professional|business|trade|fintech|technology|manufacturing)\b/i.test(meta)&&/\b(?:event|fest|festival|awards)\b/i.test(title);
  if(!eventIdentity||!/\b20\d{2}\b|\b\d+(?:st|nd|rd|th) edition\b/i.test(meta+" "+text.slice(0,800)))return null;
  const ownerKeys=identities(page,homepage);
  const identity=ownerKeys.some(key=>key.length>=5&&norm(title).includes(key));
  if(!identity)return null;
  const organiser=/\b(?:organi[sz]ed by|about (?:the )?organi[sz]ers?|organi[sz]ing committee)\b/i.exec(text);
  const action=/\b(?:express your interest|register (?:your interest|now|to attend|to visit)|get (?:a |your )?(?:delegate |visitor )?pass|book (?:your |a )?(?:stall|space|stand|booth|pass)|submit (?:your )?(?:nomination|abstract)|visitor registration|delegate registration)\b/i.exec(text);
  const participant=/\b(?:sponsors?|exhibitors?|speakers?|agenda|delegates?|hosted buyers)\b/i.exec(text);
  if(!organiser||!action||!participant)return null;
  return {role:'organiser',url:page.url,kind:'official_named_edition',excerpt:title+' | '+exactClip(text,organiser.index,organiser[0].length)+' | '+exactClip(text,action.index,action[0].length)};
}

export function expandedRoleEvidence(pages) {
  const own=pages.filter(page=>!page.error&&!page.external&&page.text);
  const homepage=own.find(p=>URL.canParse(p.url||'')&&new URL(p.url).pathname==='/')||own[0];
  return own.flatMap(page=>[...namedOwnership(page,homepage),...selfProduction(page,homepage),...declaredOwnership(page),eventEdition(page,homepage),officialNamedEdition(page,homepage)].filter(Boolean));
}

export function directoryPositioning(page) {
  const title=page.facts?.meta_title?.value||'',description=page.facts?.meta_description?.value||'',meta=title+' | '+description;
  const match=/\b(?:discover events (?:happening|nearby|near you|in your city)|find (?:information (?:of |about ))?(?:nearby |upcoming )?events (?:happening|nearby|near you|in your city)|event discovery platform|events? marketplace|event directory|ticketing platform for organi[sz]ers|list your events)\b/i.exec(meta);
  return match?{role:'provider',url:page.url,kind:'directory',excerpt:exactClip(meta,match.index,match[0].length)}:null;
}
export function eventBelongsToSite(page,event,homepage) {
  const owner=norm(event.organizer);
  if(!owner)return false;
  const legalSuffix=/^(?:in|com|org|pvtltd|pvtlimited|limited|ltd|inc|corp|corporation|llc|gmbh)$/;
  return identities(page,homepage).some(identity=>owner===identity||owner.startsWith(identity)&&legalSuffix.test(owner.slice(identity.length))||identity.startsWith(owner)&&legalSuffix.test(identity.slice(owner.length)));
}

export function hasRecallSignals(pages) {
  const own=pages.filter(p=>!p.error&&!p.external&&p.text);
  if(own.some(directoryPositioning))return false;
  const text=own.map(p=>p.text).join(' ');
  const types=[...text.matchAll(new RegExp('\\b'+EVENT+'\\b','gi'))].length;
  const owner=/\b(?:organi[sz](?:e|es|ed|er|ers|ing)|host(?:s|ed|ing)?|our events?|event portfolio|upcoming events?|flagship events?|registration|exhibitors|sponsors|book (?:your|a) (?:space|stall|booth))\b/i.test(text);
  return (types>=2&&owner)||(types>=1&&/\b(?:our events?|our conferences?|our exhibitions?|flagship events?|event organiser|organising committee|organized by|organised by)\b/i.test(text));
}
