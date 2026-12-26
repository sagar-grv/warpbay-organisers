// One role classifier. Keyword counts remain diagnostic and ICP volume stays independent.
import {expandedRoleEvidence,directoryPositioning,eventBelongsToSite,participantOnlyPage} from "./organiser-evidence.js";
import {aiEvidenceText,semanticAiOwnership} from "./organiser-ai-evidence.js";
import {recallCandidates} from "./organiser-recall.js";
import {nonOwnerClaim,customerRoleContext,editorialPage,rolePage,RULESET_VERSION} from "./ownership-scope.js";
export {RULESET_VERSION};
const EVENT = "(?:exhibitions?|trade[- ]?shows?|trade fairs?|expos?|conferences?|summits?|congress(?:es)?|forums?|conclaves?|awards(?: events| ceremonies)?)";
const positive = [
  new RegExp("\\b(?:we|our (?:team|company|group))\\s+(?:also\\s+)?(?:organi[sz]e|host|produce|run|convene|conduct)\\s+(?:[\\w-]+\\s+){0,4}" + EVENT, "i"),
  new RegExp("\\b(?:leading|professional|independent|dedicated|international|premier)\\s+(?:[\\w-]+\\s+){0,3}" + EVENT + "\\s+organi[sz]ers?\\b", "i"),
  new RegExp("\\b(?:we are|our company is|we became)\\s+(?:the |an? )?organi[sz]ers?\\s+of\\s+(?:[\\w-]+\\s+){0,3}" + EVENT, "i"),
  /\bour (?:annual |upcoming )?(?:exhibitions?|conferences?|trade shows?|summits?)\s+(?:will take place|will be held|returns?|bring together|takes place)\b/i,
  /\b(?:we are|our company is) (?:a |an )?(?:professional |leading |international )?(?:event|exhibition|conference|trade show|expo) organi[sz]ers?\b/i,
  /\b(?:we|our team) (?:have )?(?:organi[sz]ed|hosted|produced|conducted) (?:[\w-]+ ){0,4}(?:exhibitions?|conferences?|trade shows?|summits?)\b/i,
];
const negative = [
  /\b(?:our (?:software|platform|services)|we) (?:help|support|serve|enable|assist)s? (?:event |exhibition |conference )?organi[sz]ers?\b/i,
  /\b(?:we are|our company is) (?:a |an )?(?:leading |professional )?(?:booth|stand|stall) (?:builder|fabricator|contractor)s?\b/i,
  /\b(?:we (?:are|provide|offer|speciali[sz]e in|design|build)|(?:a|an|the) (?:leading |professional )?)\s*(?:exhibition (?:stand|stall)|booth|stall) (?:design|fabrication|build|construction)/i,
  /\b(?:we (?:provide|offer|sell|rent|supply)|(?:our|the) services include)\s+(?:[\w-]+\s+){0,4}(?:event software|event equipment|av equipment|event rentals|event logistics|event planning services)/i,
  /\b(?:book|hire|rent) (?:our|the) (?:venue|hall|event space|conference centre|convention center)\b/i,
  /\b(?:we are|our company is) (?:a |an )?(?:hotel|resort|event venue|wedding planner|event directory|event software provider|event service provider|media publication|logistics provider)\b/i,
  /\b(?:find|browse|search|discover) (?:all |the |upcoming )?(?:events|exhibitions|conferences) (?:worldwide|near you|from multiple organi[sz]ers)\b/i,
];
const clip = (s, i, n) => s.slice(Math.max(0, i - 25), i + n + 45).trim();
const declaredProvider = /\b(?:exhibition (?:stall|stand|booth) (?:design|fabrication|construction)|(?:stall|stand|booth) (?:designer|builder|fabricator|contractor)s?|coworking space|co-working space|event venue rental|venue booking|meeting hotels? (?:booking|platform)|(?:event|exhibition) (?:equipment|furniture) rental|wedding planner|(?:digital marketing|advertising|public relations|PR|web design|web development|experiential marketing) agency|(?:managed IT|cybersecurity|logistics) (?:services|provider)|(?:event registration|ticketing|event management) (?:software|platform)|form builder)\b/i;
const generalOrganizer=/\bevent (?:organi[sz]ers?|organi[sz](?:ing|ation) company)\b/i;
const declaredOrganizer = new RegExp("\\b"+EVENT+"\\s+(?:organi[sz]er(?:s| company)?|organi[sz]ing company)\\b|\\b(?:organi[sz]ers? of)\\s+(?:[\\w-]+\\s+){0,3}"+EVENT,"i");
function positioning(page) {
  const title=page.facts?.meta_title?.value||"",description=page.facts?.meta_description?.value||"";
  if(!title&&!description)return [];
  const meta=title+" | "+description;
  const provider=declaredProvider.exec(meta),organizer=declaredOrganizer.exec(meta)||(new RegExp("\\b"+EVENT+"\\b","i").test(meta)?generalOrganizer.exec(meta):null);
  const found=[];
  if(provider)found.push({role:"provider",url:page.url,excerpt:clip(meta,provider.index,provider[0].length),kind:"positioning"});
  if(organizer&&!provider&&!customerRoleContext(meta.slice(Math.max(0,organizer.index-110),organizer.index)))found.push({role:"organiser",url:page.url,excerpt:clip(meta,organizer.index,organizer[0].length),kind:"positioning"});
  if(!provider&&!organizer&&description){
    const named=new RegExp("^([A-Za-z0-9][\\w&' .-]{2,65}?)\\s+(?:organi[sz](?:es|ing)|produces?|hosts?|runs?|conducts?)\\s+(?:[\\w/-]+\\s+){0,5}"+EVENT+"\\b","i").exec(description);
    const norm=value=>String(value||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    const brand=norm(named?.[1]);
    if(named&&!nonOwnerClaim(description,named)&&brand.length>=4&&(norm(title).includes(brand)||norm(page.facts?.company?.value).includes(brand)))found.push({role:"organiser",url:page.url,excerpt:named[0],kind:"positioning",name:named[1]});
  }

  return found;
}
// A first-party event landing page with an edition and direct participation
// controls identifies an event lead, even before its legal owner is named.
export function eventLanding(page) {
  if(!page.url||!page.text||!URL.canParse(page.url)||page.external||page.error||participantOnlyPage(page)||editorialPage(page))return null;
  const title=page.facts?.meta_title?.value||"",description=page.facts?.meta_description?.value||"";
  const meta=title+" | "+description;
  const eventType=new RegExp("\\b"+EVENT+"\\b","i");
  if(!title||!eventType.test(meta+" "+page.text.slice(0,1000))||declaredProvider.test(meta)||/^(?:home|welcome|about us|events|contact us)$/i.test(title)||/\b(?:directory|calendar of events|find events|event listings|venue|software|solutions|services)\b/i.test(title))return null;
  const year=meta.match(/\b20\d{2}\b/)||page.text.slice(0,1200).match(/\b20\d{2}\b/);
  const admission=page.text.match(/\b(?:pre[- ]?register|register now|register today|register (?:as (?:a )?)?(?:visitor|delegate)|get (?:your )?(?:tickets?|visitor pass)|book (?:your )?(?:ticket|pass|stand|stall|booth)|buy tickets?|registration (?:now open|is open)|delegate registration|visitor registration)\b/i);
  const participation=page.text.match(/\b(?:be(?:come)? (?:a |an )?(?:sponsor|exhibitor|speaker)|sponsorship opportunities|exhibitor registration|book (?:a |your )?(?:stand|stall|booth|space)|exhibit with us|apply to speak|call for speakers|exhibitor enquir(?:y|ies)|speakers|exhibitors|sponsors)\b/i);
  if(!year||!admission||!participation)return null;
  return {role:"organiser",url:page.url,kind:"event_landing",excerpt:title+" | "+clip(page.text,admission.index,admission[0].length)+" | "+clip(page.text,participation.index,participation[0].length)};
}

// Recognise explicit third-person attribution to the site's own named brand.
// A dedicated event homepage can identify that brand in its page title even
// when the website omits Organization metadata or a legal company name.
function namedHostEvidence(page) {
  if (!page.url || !page.text || !page.facts || !URL.canParse(page.url)) return null;
  const title = page.facts?.meta_title?.value || "";
  const titleParts = title.split(/\s+\|\s+/);
  const eventTitle = new RegExp("\\b" + EVENT + "\\b", "i").test(title);
  const homepage = new URL(page.url).pathname === "/";
  const brand = page.facts?.company?.value || (homepage && eventTitle && titleParts.length > 1 ? titleParts[0] : "");
  if (!brand || brand.length < 3 || brand.length > 70 || /^(?:home|welcome|upcoming events|events|conference|exhibition)$/i.test(brand)) return null;
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const event = eventTitle ? "(?:" + EVENT + "|events?)" : EVENT;
  const pattern = new RegExp("\\b" + event + "\\s+(?:was |is |being )?(?:hosted|organi[sz]ed|produced) by\\s+" + escaped + "(?=$|[.,!?;:)\\]]|\\s+(?:I|we|they|the|in|at|for|on|and|with|which|where|to)\\b)", "i");
  const match = pattern.exec(page.text);
  return match ? {role:"organiser",url:page.url,excerpt:clip(page.text,match.index,match[0].length),name:brand,kind:"named_host"} : null;
}

function relevantOwnedEvent(page,event) {
  const type=new RegExp("\\b"+EVENT+"\\b","i");
  if(event.categories?.some(category=>category!=="Other"&&category!=="Unverified")||type.test(event.name||""))return true;
  if(/\b(?:badminton|sports tournament|gala party|birthday|wedding|concert|comedy night|wellness workshop|dance class|pottery|craft workshop)\b/i.test(event.name||""))return false;
  const meta=(page.facts?.meta_title?.value||"")+" "+(page.facts?.meta_description?.value||"");
  if(type.test(meta))return true;
  const text=String(page.text||"");
  return /\b(?:industry|business|professional|trade|investing|telecoms|technology|manufacturing|enterprise|market)\b/i.test(meta)&&/\b(?:be(?:come)? (?:a |an )?(?:sponsor|exhibitor)|sponsorship opportunities|book (?:a |your )?(?:stand|booth|space))\b/i.test(text)&&/\b(?:register now|get (?:a |your )?(?:event |delegate |visitor )?pass|delegate registration|visitor registration|book (?:your )?pass)\b/i.test(text);
}

export function roleEvidence(pages = []) {
  pages=pages.map(rolePage);
  const hits = [];
  const own=pages.filter(p=>!p.external&&!p.error);
  const directory=own.map(directoryPositioning).filter(Boolean);
  const homepage=own.find(p=>p.url&&URL.canParse(p.url)&&new URL(p.url).pathname==="/")||own[0];
  hits.push(...directory);
  for (const page of pages) {
    if (page.external||page.error) continue;
    const text = String(page.text || "");
    for (const [role, patterns] of [["organiser", positive], ["provider", negative]]) {
      for (const pattern of patterns) {
        // Do not let a misleading first match hide a later valid ownership
        // statement on the same page.
        const matches=text.matchAll(new RegExp(pattern.source,pattern.flags.includes("g")?pattern.flags:pattern.flags+"g"));
        for(const m of matches){
          if(role==="organiser"&&nonOwnerClaim(text,m))continue;
          hits.push({role,url:page.url,excerpt:clip(text,m.index,m[0].length)});break;
        }
      }
    }
    hits.push(...positioning(page));
    const landing=eventLanding(page);if(landing)hits.push(landing);
    const namedHost = namedHostEvidence(page);
    if (namedHost) hits.push(namedHost);
    for (const event of page.events || []) {
      if (event.owned && event.name && (event.organizer||event.ownershipExcerpt)&&(!directory.length||eventBelongsToSite(page,event,homepage))&&!participantOnlyPage(page)&&relevantOwnedEvent(page,event)) hits.push({ role: "organiser", url: page.url, excerpt: event.ownershipExcerpt||event.name + " organised by " + event.organizer, kind:event.ownershipKind==="scoped_portfolio"?"scoped_portfolio":"owned_event" });
    }
  }
  const eligible=new Set(["named_ownership","owned_portfolio","event_edition","declared_ownership","official_named_edition","branded_production"]);
  hits.push(...expandedRoleEvidence(pages).filter(e=>eligible.has(e.kind)&&(!directory.length||e.kind==="named_ownership"||e.kind==="owned_portfolio")));
  hits.push(...recallCandidates(pages));
  return hits;
}
export function classifyRole(pages) {
  const evidence = roleEvidence(pages);
  const yes = evidence.find(e => e.role === "organiser");
  const no = evidence.find(e => e.role === "provider");
  const directOwned=new Set(["owned_event","named_host","named_ownership","owned_portfolio","declared_ownership","branded_production","production_identity"]);
  const inferredEdition=new Set(["event_edition","official_named_edition","official_event_identity","multilingual_edition"]);
  // CTA-based edition inference can support an event brand, but it cannot
  // override explicit provider evidence. Explicit first-party production
  // remains sufficient for organisations that both supply and own events.
  const owned=evidence.find(e=>e.role==="organiser"&&(directOwned.has(e.kind)||!no&&inferredEdition.has(e.kind)));
  const organizer = owned || yes && !no ? true : no && !yes ? false : null;
  const reason = owned ? (["event_edition","official_named_edition","official_event_identity","multilingual_edition"].includes(owned.kind)?"Official event edition with direct participation and exhibitor evidence.":owned.kind==="declared_ownership"?"Explicit first-party organiser identity for relevant events.":"Explicit ownership or hosting evidence on the website.") : yes && no ? "Conflicting organiser and service-provider evidence." : yes?.kind==="event_landing" ? "First-party event website with an identified edition and registration evidence." : yes ? "Explicit organiser role on its own site." : no ? "Explicit service-provider or other business role on its own site." : "No explicit organiser or non-organiser role found.";
  return { organizer, reason, confidence: organizer === null ? 0 : 85, evidence, engine: "rules", ruleset: RULESET_VERSION };
}
// compatibility for callers that supply historical qualification data
export function hasOwnEvidence(qual, text) {
  const hits = roleEvidence([{ text }]);
  return { self: hits.some(e => e.role === "organiser"), events: false, ok: hits.some(e => e.role === "organiser") };
}
export async function decide({url, conditions, fields, text, pages, aiFn, mode = "hybrid"}) {
  const own = (pages || [{ url, text }]).map(rolePage);
  const rule = classifyRole(own);
  if (mode === "rules" || (mode === "hybrid" && rule.organizer !== null && !conditions)) return rule;
  if (!aiFn) return { ...rule, ...(conditions || mode === "ai" ? { organizer: null, confidence: 0, reason: rule.reason + " AI evaluation unavailable for requested conditions." } : {}), ai: { calls: 0, unavailable: true, failed: Boolean(conditions || mode === "ai") } };
  try {
    const clean = aiEvidenceText(own);
    const result = await aiFn({url, conditions, fields, text: clean, rule: rule.organizer});
    const quote = String(result?.quote || "").trim();
    const source=own.find(p=>!p.external&&!p.error&&p.text?.toLowerCase().includes(quote.toLowerCase()));
    if (![true, false, null].includes(result?.organizer) || (result.organizer !== null && (!quote || !source || !clean.toLowerCase().includes(quote.toLowerCase())))) throw new Error("AI response lacked a matching evidence quote");
    const validationSource=source?{url:source.url,text:quote,facts:{company:source.facts?.company}}:null;
    const quoteRole=validationSource?roleEvidence([validationSource]):[];
    const strongQuote=quoteRole.some(e=>e.role==="organiser")||validationSource&&expandedRoleEvidence([validationSource]).some(e=>e.role==="organiser"&&e.kind==="explicit_production");
    const providerQuote=quoteRole.some(e=>e.role==="provider");
    const conflict=rule.evidence.some(e=>e.role==="provider")&&!quoteRole.some(e=>["named_ownership","owned_portfolio","declared_ownership"].includes(e.kind));
    const semantic=process.env.SCREEN_AI_SEMANTIC==="1"?semanticAiOwnership(result,own,rule):null;
    const supported=result.organizer===null||result.organizer===true&&(rule.organizer===true||strongQuote&&!conflict||semantic)||result.organizer===false&&(providerQuote||rule.organizer===false||Boolean(conditions));
    if(!supported){
      const preserved=conditions?null:rule.organizer;
      return {...rule,organizer:preserved,confidence:preserved===null?0:rule.confidence,reason:preserved===null?"AI suggested a classification, but the source did not establish the website owner's role.":rule.reason,ai:{calls:1,...(result.usage||{}),unsupported:true}};
    }
    // Benchmark comparison did not preserve precision when AI promoted unknowns.
    // Keep the source-backed suggestion available for a human review, not sales.
    if(!conditions&&rule.organizer===null&&result.organizer!==null){
      const suggestion=result.organizer?'organiser':'non-organiser';
      const advisory=(semantic||[{url:source?.url||url,excerpt:quote}]).map(item=>({...item,role:'uncertain',kind:'ai_review_suggestion'}));
      return {...rule,reason:`AI suggests ${suggestion}; verify the cited ownership evidence before changing classification.`,evidence:[...rule.evidence,...advisory],ai:{calls:1,...(result.usage||{}),suggestion:result.organizer,reviewRequired:true}};
    }
    return { ...rule, organizer: result.organizer, confidence: result.organizer === null ? 0 : 75, reason: String(result.reason || "AI evaluated the evidence").slice(0, 400), engine: "ai", evidence: [...rule.evidence, ...(semantic|| (quote ? [{role: result.organizer === true ? "organiser" : result.organizer===false?"provider":"uncertain", url: source?.url || url, excerpt: quote}] : []))], ai: {calls: 1, ...(result.usage || {})} };
  } catch (error) {
    return { ...rule, organizer: null, confidence: 0, reason: "AI evaluation failed: " + String(error.message).slice(0, 140), ai: {calls: 1, failed: true} };
  }
}
