// Decision step. Rules pre-filter the clear cases. AI decides the rest (true / false / null) when it is available. Rules are the fallback.
// An AI function can be plugged in (aiFn). It is asked only when the rules are unsure (null), and it can only answer true / false / null.
// If it is missing, fails or returns junk, the rule result stands and the reason says so. No AI is used unless aiFn is passed.
export async function decide({ url, qual, conditions, fields, text, aiFn, margin = 0 }) {
  const ruled = qual.verdict === "Next stage" ? true : qual.verdict === "No" ? false : null;
  const base = { organizer: ruled, reason: qual.why, engine: "rules" };
  // Clear cases stay with the rules (no AI call): a clear No (auto-No, booth builder, or No ahead by 3+) or a clear Yes (Yes ahead by 3+).
  const clearNo = qual.verdict === "No" && (margin <= -3 || /^(Booth|\d+ irrelevant keywords \(auto)/.test(qual.why));
  const clearYes = qual.verdict === "Next stage" && margin >= 3;
  if (clearNo || clearYes || !aiFn) return base;
  try {
    const r = await aiFn({ url, conditions, fields, text, rule: qual.verdict });
    if (r && [true, false, null].includes(r.organizer) && typeof r.reason === "string") return { organizer: r.organizer, reason: r.reason.slice(0, 300), engine: "ai" };
    return { ...base, reason: base.reason + " (AI answer was not usable, rules used)" };
  } catch { return { ...base, reason: base.reason + " (AI unavailable, rules used)" }; }
}
