// Ideal customer profile scoring for organisers. Deterministic: every point has a reason shown in the app.
// Weights are editable in the app (stored in the App Settings tab under "icp").
export const DEFAULT_ICP = {
  wOrg: 25,        // confirmed organiser (Yes); Maybe counts 10
  wEvents: 30,     // upcoming events: dated events count more than undated
  wEmail: 20,      // a contact email is on file (high confidence scores full)
  wPhone: 10,      // a phone number is on file
  wAddress: 10,    // an office address is on file
  wQuality: 5,     // data-quality bonus from the scan's own confidence
  requireEvents: false, // if on, organisers with no upcoming events score 0
  requireEmail: false,  // if on, organisers with no email score 0
};
export function score(r, icp = DEFAULT_ICP) {
  const reasons = [], missing = [];
  let s = 0;
  const evs = (r.events?.list || []);
  const dated = evs.filter(e => /\d{4}/.test(String(e.date || ""))).length;
  if (r.org === "Yes") { s += icp.wOrg; reasons.push("Confirmed event organiser"); }
  else if (r.org === "Maybe") { s += Math.min(icp.wOrg, 10); reasons.push("Likely organiser (association, media or publisher)"); }
  else missing.push("Not confirmed as an organiser");
  if (evs.length) {
    const pts = Math.min(icp.wEvents, 9 * Math.min(dated, 3) + 4 * Math.min(evs.length - dated, 2));
    s += pts;
    reasons.push(evs.length + " upcoming event" + (evs.length > 1 ? "s" : "") + (dated ? ", " + dated + " with a date" : " (no dates found)"));
  } else missing.push("No upcoming events found");
  if (r.email?.v) { const hi = (r.email?.c || 0) >= 60; s += hi ? icp.wEmail : Math.round(icp.wEmail * 0.6); reasons.push("Contact email on file" + (hi ? "" : " (lower confidence)")); } else missing.push("No contact email");
  if (r.phone?.v) { s += icp.wPhone; reasons.push("Phone number on file"); }
  if (r.address?.v) { s += icp.wAddress; reasons.push("Office address on file"); }
  s += Math.round((r.overall || 0) / 100 * icp.wQuality);
  if ((icp.requireEvents && !evs.length) || (icp.requireEmail && !r.email?.v)) s = 0;
  return { score: Math.min(100, s), reasons, missing };
}
export const band = s => s == null ? "" : s >= 70 ? "x" : s >= 45 ? "g" : s >= 20 ? "f" : "l";
export const bandLabel = s => s == null ? "Not scanned" : s >= 70 ? "Strong fit" : s >= 45 ? "Good fit" : s >= 20 ? "Weak fit" : "Poor fit";
