// One role classifier. Keyword counts remain diagnostic and ICP volume stays independent.
export const RULESET_VERSION = "role-evidence-v4";
const EVENT = "(?:exhibitions?|trade[- ]shows?|trade fairs?|expos?|conferences?|summits?|congress(?:es)?|forums?|awards(?: events| ceremonies)?)";
const positive = [
  new RegExp("\\b(?:we|our (?:team|company|group))\\s+(?:also\\s+)?(?:organi[sz]e|host|produce|run|convene|conduct)\\s+(?:[\\w-]+\\s+){0,4}" + EVENT, "i"),
  new RegExp("\\b(?:leading|professional|independent|dedicated|international|premier)\\s+(?:[\\w-]+\\s+){0,3}" + EVENT + "\\s+organi[sz]ers?\\b", "i"),
  new RegExp("\\b(?:we are|our company is|we became)\\s+(?:the |an? )?organi[sz]ers?\\s+of\\s+(?:[\\w-]+\\s+){0,3}" + EVENT, "i"),
  /\bour (?:annual |upcoming )?(?:exhibitions?|conferences?|trade shows?|summits?)\b/i,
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
  return match ? {role:"organiser",url:page.url,excerpt:clip(page.text,match.index,match[0].length),name:brand} : null;
}

export function roleEvidence(pages = []) {
  const hits = [];
  for (const page of pages) {
    if (page.external) continue;
    const text = String(page.text || "");
    for (const [role, patterns] of [["organiser", positive], ["provider", negative]]) {
      for (const pattern of patterns) {
        const m = pattern.exec(text);
        if (m) {
          const prefix=text.slice(Math.max(0,m.index-45),m.index);
          if(role==="organiser"&&/\b(?:for|help|support|serve|enable|assist|our clients are|our customers are)\s+(?:the\s+|a\s+|an\s+)?$/i.test(prefix))continue;
          hits.push({ role, url: page.url, excerpt: clip(text, m.index, m[0].length) });
        }
      }
    }
    const namedHost = namedHostEvidence(page);
    if (namedHost) hits.push(namedHost);
    for (const event of page.events || []) {
      if (event.owned && event.name && (event.organizer||event.ownershipExcerpt)) hits.push({ role: "organiser", url: page.url, excerpt: event.ownershipExcerpt||event.name + " organised by " + event.organizer });
    }
  }
  return hits;
}
export function classifyRole(pages) {
  const evidence = roleEvidence(pages);
  const yes = evidence.find(e => e.role === "organiser");
  const no = evidence.find(e => e.role === "provider");
  const organizer = yes && !no ? true : no && !yes ? false : null;
  const reason = yes && no ? "Conflicting organiser and service-provider evidence." : yes ? "Explicit organiser role on its own site." : no ? "Explicit service-provider role on its own site." : "No explicit organiser or non-organiser role found.";
  return { organizer, reason, confidence: organizer === null ? 0 : 85, evidence, engine: "rules", ruleset: RULESET_VERSION };
}
// compatibility for callers that supply historical qualification data
export function hasOwnEvidence(qual, text) {
  const hits = roleEvidence([{ text }]);
  return { self: hits.some(e => e.role === "organiser"), events: false, ok: hits.some(e => e.role === "organiser") };
}
export async function decide({url, conditions, fields, text, pages, aiFn, mode = "hybrid"}) {
  const own = pages || [{ url, text }];
  const rule = classifyRole(own);
  if (mode === "rules" || (mode === "hybrid" && rule.organizer !== null && !conditions)) return rule;
  if (!aiFn) return { ...rule, ...(conditions || mode === "ai" ? { organizer: null, confidence: 0, reason: rule.reason + " AI evaluation unavailable for requested conditions." } : {}), ai: { calls: 0, unavailable: true, failed: Boolean(conditions || mode === "ai") } };
  try {
    const clean = own.filter(p => !p.external).map(p => p.text).join("\n").slice(0, 12000);
    const result = await aiFn({url, conditions, fields, text: clean, rule: rule.organizer});
    const quote = String(result?.quote || "").trim();
    if (![true, false, null].includes(result?.organizer) || (result.organizer !== null && (!quote || !clean.toLowerCase().includes(quote.toLowerCase())))) throw new Error("AI response lacked a matching evidence quote");
    return { ...rule, organizer: result.organizer, confidence: result.organizer === null ? 0 : 75, reason: String(result.reason || "AI evaluated the evidence").slice(0, 400), engine: "ai", evidence: [...rule.evidence, ...(quote ? [{role: result.organizer === true ? "organiser" : "provider", url: own.find(p => p.text?.toLowerCase().includes(quote.toLowerCase()))?.url || url, excerpt: quote}] : [])], ai: {calls: 1, ...(result.usage || {})} };
  } catch (error) {
    return { ...rule, organizer: null, confidence: 0, reason: "AI evaluation failed: " + String(error.message).slice(0, 140), ai: {calls: 1, failed: true} };
  }
}
