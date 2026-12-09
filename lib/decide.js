// Decision step. Rules pre-filter the clear cases. AI decides the rest (true / false / null) when it is available. Rules are the fallback.
// An AI function can be plugged in (aiFn). It is asked only when the rules are unsure (null), and it can only answer true / false / null.
// If it is missing, fails or returns junk, the rule result stands and the reason says so. No AI is used unless aiFn is passed.
export async function decide({ url, qual, conditions, fields, text, aiFn, margin = 0 }) {
  const ruled = qual.verdict === "Next stage" ? true : qual.verdict === "No" ? false : null;
  const base = { organizer: ruled, reason: qual.why, engine: "rules" };
  // Clear cases stay with the rules (no AI call): a clear No (auto-No, booth builder, or No ahead by 3+) or a clear Yes (Yes ahead by 3+).
  // Meta title/description is a strong signal: when it says the company organises events itself, only an automatic No or a booth builder overrides it.
  const hard = qual.verdict === "No" && /^(Booth|Describes itself|\d+ irrelevant keywords \(auto)/.test(qual.why);
  // When the keyword rules say No (but not a hard No) and the meta says organiser, the two conflict: AI arbitrates, or the rule No stands.
  if (qual.metaOrg && !hard && qual.verdict !== "No") return { organizer: true, reason: "Meta description says organiser (\"" + qual.metaOrg.slice(0, 60) + "\"); keyword rules said " + qual.verdict, engine: "rules+meta" };
  // Only hard patterns auto-exclude without AI: the auto-No keyword flood, booth/stand builders, and venue/media self-descriptions. A keyword-margin No is a weak signal: AI arbitrates, else the rule No stands.
  const clearNo = qual.verdict === "No" && /^(Booth|Describes itself|\d+ irrelevant keywords \(auto)/.test(qual.why);
  const clearYes = qual.verdict === "Next stage" && margin >= 3;
  if (clearNo || clearYes || !aiFn) return base;
  try {
    const r = await aiFn({ url, conditions, fields, text, rule: qual.verdict });
    if (r && [true, false, null].includes(r.organizer) && typeof r.reason === "string") {
      // An AI yes overturning a keyword No must be backed by a strong B2B-event signal on the page itself; otherwise the rules stand.
      if (r.organizer === true && qual.verdict === "No" && !/\b(conferences?|congresses?|conventions?|exhibitions?|expos?|trade shows?|trade fairs?|summits?|conclaves?|symposiums?|symposia|forums?)\b/i.test(text || "")) {
        return { ...base, reason: base.reason + " (AI said yes but the page shows no conference/exhibition/trade-show signal, rules used)" };
      }
      return { organizer: r.organizer, reason: r.reason.slice(0, 300), engine: "ai" };
    }
    return { ...base, reason: base.reason + " (AI answer was not usable, rules used)" };
  } catch { return { ...base, reason: base.reason + " (AI unavailable, rules used)" }; }
}
