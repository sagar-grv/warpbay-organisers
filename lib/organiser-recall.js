import {directoryPositioning,participantOnlyPage} from "./organiser-evidence.js";
import {nonOwnerClaim,editorialPage} from "./ownership-scope.js";

// Recall candidates must still describe first-party control of a relevant event.
// A classification score or an event keyword on its own is insufficient.
const EVENT= /\b(?:conferences?|exhibitions?|summits?|trade[- ]?shows?|trade fairs?|expos?|congress(?:es)?|conclaves?|industry forums?|business awards|leadership awards|industry awards)\b/i;
const TYPE_LIST=[/\bconferences?\b/i,/\bexhibitions?|\bexpos?\b/i,/\bsummits?|\bcongress(?:es)?\b/i,/\btrade[- ]?shows?|\btrade fairs?\b/i,/\bindustry forums?|\b(?:business|industry|leadership) awards\b/i];
const norm=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const clip=(text,index,n)=>text.slice(Math.max(0,index-35),index+n+90).trim();
const supplier=/\b(?:stall fabrication|stall design|stand fabrication|booth design|booth construction|audio visual equipment|av rental|event venue rental|event software|event ticketing platform|event directory|car rental|wedding planner|event staffing|exhibition logistics|find events near you|discover events in your city)\b/i;
const irrelevant=/\b(?:casino|sports betting|online gambling|hotel booking|event discovery marketplace|venue for rent|coworking space)\b/i;

function metadata(page){return [page.facts?.meta_title?.value,page.facts?.meta_description?.value].filter(Boolean).join(' | ');}
function siteBrand(page,home){
  const u=new URL(page.url),first=u.hostname.replace(/^www\./,'').split('.')[0];
  const org=home?.facts?.company?.value||page.facts?.company?.value||'';
  return [norm(first),norm(org)].filter(v=>v.length>=4&&v.length<=70);
}
function distinctTypes(text){return TYPE_LIST.filter(pattern=>pattern.test(text)).length;}
function isIdentityPage(page,home){return page===home||/\b(?:about|company|our[-_ ]?story|who[-_ ]?we[-_ ]?are|services|expertise)\b/i.test(new URL(page.url).pathname.replace(/[-_/]/g,' '));}

function productionIdentity(page,home){
  const text=String(page.text||''),meta=metadata(page);
  const ownStatement=/\b(?:we|our company|our team|our group|(?:a|an|the) (?:leading |premier |professional |multi-faceted )?company)(?:\s+(?:are|is|have|been|also|primarily|firmly|specialise|specialize|focuses|focused|focus|dedicated|involved|in|on|to)){0,7}\s+(?:organi[sz](?:e|es|ed|ing)|(?:design|develop|conceptuali[sz]e)(?:s|ing)? and (?:produc|organi[sz])(?:e|es|ing)|(?:organi[sz]ing and managing|planning and managing))\s+[^.!?\n]{0,180}/gi;
  const named=/\b(?:designs and produces|conceptuali[sz]es and organi[sz]es|organi[sz]es and manages|speciali[sz]es in organi[sz]ing|focused on organi[sz]ing|expertise in organi[sz]ing|primarily involved in (?:the field of )?organi[sz]ing)\b[^.!?\n]{0,180}/gi;
  for(const pattern of [ownStatement,named]){
    for(const m of text.matchAll(pattern)){
      const section=clip(text,m.index,m[0].length),before=text.slice(Math.max(0,m.index-80),m.index),direct=EVENT.test(m[0]);
      if(!direct||nonOwnerClaim(text,m)||supplier.test(section)||/\b(?:on behalf of|for our clients' events|booths? for|stands? for|graphics for|logistics for|trade delegations? to|pavilions? at)\b/i.test(section))continue;
      const eventObject=EVENT.exec(m[0]);
      if(eventObject&&/^\s+(?:graphics|displays?|booths?|stands?|stalls?|services?|equipment|logistics|signage|lighting|marketing|furniture|fabrication|management software|construction)\b/i.test(m[0].slice(eventObject.index+eventObject[0].length)))continue;
      const primary=isIdentityPage(page,home)&&!irrelevant.test(meta);
      const branded=siteBrand(page,home).some(key=>norm(before).includes(key));
      if(pattern===named&&!primary&&!branded)continue;
      if(pattern===named&&!branded&&!(/\b(?:company|we|our|firm|team|organisation|organization)\b/i.test(before)||primary&&distinctTypes(m[0])>=2))continue;
      if(!primary&&!branded)continue;
      if(distinctTypes(m[0])<1)continue;
      return {role:'organiser',kind:'production_identity',url:page.url,excerpt:section};
    }
  }
  return null;
}

function officialEvent(page,home){
  const title=page.facts?.meta_title?.value||'',description=page.facts?.meta_description?.value||'',meta=title+' | '+description,text=String(page.text||'');
  if(!title||editorialPage(page)||supplier.test(meta)||irrelevant.test(meta)||participantOnlyPage(page)||/\b(?:news|blog|event list|calendar of events|event services|venue rental|marketing agency|travel agency|MICE services|client events?|case study)\b/i.test(title))return null;
  const type=EVENT.test(meta)||EVENT.test(text.slice(0,750));
  const brand=siteBrand(page,home).some(key=>norm(title).includes(key)||norm(description).includes(key));
  if(!type||!brand)return null;
  const metaDate=/\b(?:20[1-9]\d|\d{1,3}(?:st|nd|rd|th)\s+edition|annual edition)\b/i.exec(meta);
  const dateSource=metaDate?meta:text.slice(0,1300);
  const date=metaDate||/\b(?:20[1-9]\d\s+(?:expo|exhibition|conference|summit|trade fair)|(?:expo|exhibition|conference|summit|edition|trade fair)\s+20[1-9]\d|\d{1,3}(?:st|nd|rd|th)\s+edition|\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20[1-9]\d)\b/i.exec(text.slice(0,1300));
  // Official exhibition information can remain available between registrations.
  const controls=[/\b(?:exhibitor (?:profile|list|manual|tariff|enquir(?:y|ies))|why exhibit|exhibit(?:ing)? (?:at|with us)|book (?:your|a) (?:stall|space|stand|booth))\b/i,/\b(?:visitor profile|why visit|visitor registration|delegate registration|register to attend|get (?:your|a) pass|register your interest|attendee information|hosted buyers)\b/i,/\b(?:speaker (?:profile|list|enquiry)|call for speakers|agenda|conference program(?:me)?|program schedule|sponsorship opportunities|become a sponsor|sponsor (?:list|profile))\b/i,/\b(?:organi[sz]ed by|organi[sz]ers? profile|about (?:the )?organi[sz]ers?|organi[sz]ing committee)\b/i].map(pattern=>pattern.exec(text)).filter(Boolean);
  if(!date||controls.length<2)return null;
  return {role:'organiser',kind:'official_event_identity',url:page.url,excerpt:title+' | '+clip(dateSource,date.index,date[0].length)+' | '+controls.slice(0,2).map(m=>clip(text,m.index,m[0].length)).join(' | ')};
}

function multilingualEdition(page,home){
  if(editorialPage(page)||participantOnlyPage(page))return null;
  const meta=metadata(page),text=String(page.text||'');
  const category=/(?:\bferia(?:s)?\b|\bcongreso(?:s)?\b|\bsalon(?:s)? professionnel(?:s)?\b|\bmesse(?:n)?\b|\bconvegno\b|\bвыставк[аи]\b|展览会|展覽會|博览会|展会|전시회|박람회)/i.exec(meta+' '+text.slice(0,850));
  const ownership=/(?:\borgani[sz]amos\b|\borgani[sz]ador(?:es)? de\b|\bveransta(?:lter|lten)\b|\borganisateur(?:s)? de\b|主办单位|主辦單位|主催|주최|주관|Organized by|Organised by)/i.exec(text);
  const controls=/(?:exhibitor|sponsor|registration|visit|展商|参展|参观|출전|참관|참가신청|등록|전시 참가)/i.exec(text);
  if(!category||!ownership||!controls||!(/\b20\d{2}\b/.test(meta+' '+text.slice(0,1000)))||!siteBrand(page,home).some(key=>norm(meta).includes(key)))return null;
  return {role:'organiser',kind:'multilingual_edition',url:page.url,excerpt:meta+' | '+clip(text,ownership.index,ownership[0].length)+' | '+clip(text,controls.index,controls[0].length)};
}

export function recallCandidates(pages){
  const own=pages.filter(p=>p.url&&URL.canParse(p.url)&&!p.external&&!p.error&&p.text);
  if(!own.length)return [];
  const home=own.find(p=>new URL(p.url).pathname==='/')||own[0];
  if(irrelevant.test(metadata(home))||own.some(directoryPositioning))return [];
  return own.flatMap(page=>[productionIdentity(page,home),officialEvent(page,home),multilingualEdition(page,home)].filter(Boolean));
}
