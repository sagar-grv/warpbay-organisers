// Ownership tests must describe the website's own role, not its customers,
// a testimonial, or an adjacent service. Discovery intentionally keeps the
// complete text and CTA signals separate from this narrower role evidence.
export const RULESET_VERSION="role-evidence-v9-scoped-ownership";
export const OWNERSHIP_SCOPE_VERSION=1;
export const TESTIMONIAL_SELECTOR='[class*="testimonial"],[id*="testimonial"],[class*="customer-review"],[class*="client-review"],[class*="customer-quote"],[class*="client-quote"],[itemprop="review"]';
const eventEnd=/\b(?:exhibitions?|trade[- ]?shows?|trade fairs?|expos?|conferences?|summits?|congress(?:es)?|forums?|conclaves?|awards(?: events| ceremonies)?)$/i;
const serviceObject=/^\s+(?:graphics|displays?|booths?|stands?|stalls?|[\w-]+\s+(?:booths?|stands?|stalls?)|services?|equipment|logistics|transport|signage|lighting|marketing|advertising|furniture|fabrication|construction|software|ticketing|staffing|registration (?:software|services?|systems?)|management (?:software|services?|systems?)|venue (?:hire|rental)|design (?:services?|solutions?))\b/i;
// Match only the immediate left context, stopping at punctuation/new sentences.
const customerPrefix=/(?:\b(?:trusted|used|chosen|preferred|recommended|hired|selected|engaged|endorsed|supported) by|\b(?:our )?(?:clients|customers|users|partners|members) (?:are|include|includes|such as)|\b(?:for|help(?:s|ing)?|support(?:s|ing)?|serv(?:e|es|ing)|enable(?:s|ing)?|assist(?:s|ing)?|work(?:s|ing)? with|partner(?:s|ing)? with|solutions? for|services? to|made for|designed for|built for))\s+(?:(?:the|a|an|our|their|world['’]s|most|top|leading|professional|international|dedicated|premier|independent|many|hundreds of)\s+){0,6}$/i;
export function customerRoleContext(prefix){
  return customerPrefix.test(String(prefix||"").split(/[.!?;|\n]/).at(-1)||"");
}
export function nonOwnerClaim(text,match){
  const start=match.index??0,claim=String(match[0]||"");
  const before=String(text||"").slice(Math.max(0,start-110),start);
  const after=String(text||"").slice(start+claim.length,start+claim.length+90);
  if(customerRoleContext(before))return true;
  if(eventEnd.test(claim)&&serviceObject.test(after))return true;
  // These are the same explicit subcontracting distinctions used by the
  // stronger ownership extractors; do not verify a logistics/service claim.
  if(eventEnd.test(claim)&&/^\s+(?:on behalf of|for (?:our|their|the) clients\b|services? for\b)/i.test(after))return true;
  return false;
}
// Passive attribution must conclude at the actual owner name. "Brand Events
// Partners" is not a witness for "Brand Events". Allow legal suffixes and
// explicit sentence/clause boundaries, never arbitrary name continuations.
export function completeOwnerName(after){
  const suffix=String(after||"").replace(/^\s+(?:(?:pvt\.?\s*(?:ltd\.?|limited)|private\s+limited|ltd\.?|limited|inc\.?|corp\.?|corporation|llc|gmbh)\b)[ ]*/i," ");
  return !suffix.trim()||/^\s*(?:[.,!?;:|)\]]|(?:and|with|in|at|on|for|under|since|this|the|will|has|was|is|we|they|which|where|register|visit|book|get)\b|\d{4}\b)/i.test(suffix);
}
// Client case studies, news and blog reports often display the client's
// registration widgets. They can provide explicit own-event proof, but a
// date + CTA on an editorial page isn't itself proof of ownership.
export function editorialPage(page){
  if(!page?.url||!URL.canParse(page.url))return false;
  const path=new URL(page.url).pathname;
  return /(?:^|\/)(?:blogs?|news|articles?|insights|resources|press(?:[-_]releases?)?|case[-_]studies|client[-_]stories|testimonials?)(?:\/|$)/i.test(path);
}
export function roleText(page){
  const text=String(page?.text||"");
  // Store just offsets, not duplicated HTML or a second long page text.
  const ranges=Array.isArray(page?.ownershipExcluded)?page.ownershipExcluded:[];
  if(!ranges.length)return text;
  const usable=ranges.filter(r=>Array.isArray(r)&&r.length===2&&Number.isInteger(r[0])&&Number.isInteger(r[1])&&r[0]>=0&&r[1]>r[0]&&r[1]<=text.length).sort((a,b)=>a[0]-b[0]);
  let result="",cursor=0;
  for(const [start,end] of usable){if(end<=cursor)continue;const from=Math.max(cursor,start);result+=text.slice(cursor,from)+"."+" ".repeat(Math.max(0,end-from-1));cursor=end;}
  return result+text.slice(cursor);
}
export const rolePage=page=>page?.ownershipExcluded?.length?{...page,text:roleText(page),ownershipExcluded:[]}:page;
