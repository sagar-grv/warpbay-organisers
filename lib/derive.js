// Derived fields (no extra sheet columns needed): keyword score, Association category, Location split, Fit from upcoming events.
export const DEFAULT_KW = { expo: 1, summit: 1, conference: 1, awards: 1, forum: 1, congress: 1, conclave: 1, exhibition: 1, "trade show": 1, "trade fair": 1, symposium: 1, festival: 1, roadshow: 1, masterclass: 1 };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function kwMatch(text, kw) {
  const hit = [];
  for (const k of Object.keys(kw)) { const re = new RegExp("\\b" + esc(k).replace(/\\? /g, "[ -]?") + "s?\\b", "i"); if (re.test(text)) hit.push(k); }
  return hit;
}
// Score from OUR keywords: share of keyword weight matched. All keywords matched = 98, none = 0, each extra match raises it.
export function kwScore(hit, kw) {
  const tot = Object.values(kw).reduce((a, b) => a + (+b || 0), 0) || 1;
  const got = hit.reduce((a, k) => a + (+kw[k] || 0), 0); const f = Math.min(1, got / tot);
  return f ? Math.min(98, Math.round(30 + 68 * Math.sqrt(f))) : 0;
}
export const label = s => s >= 85 ? "Excellent" : s >= 65 ? "Good" : s >= 40 ? "Fair" : s > 0 ? "Low" : "None";
const STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "Chandigarh", "Jammu and Kashmir", "Puducherry"];
const CITIES = ["Mumbai", "New Delhi", "Delhi", "Bengaluru", "Bangalore", "Chennai", "Hyderabad", "Pune", "Kolkata", "Ahmedabad", "Gurugram", "Gurgaon", "Noida", "Jaipur", "Surat", "Lucknow", "Kochi", "Indore", "Nagpur", "Chandigarh", "Mohali", "Vadodara", "Coimbatore", "Bhopal", "Thane", "Navi Mumbai", "Goa", "Visakhapatnam", "Ludhiana", "Patna", "Greater Noida", "Ghaziabad", "Faridabad", "Mira Road"];
const COUNTRIES = { india: "India", "united states": "United States", usa: "United States", "u.s.a": "United States", "united kingdom": "United Kingdom", uk: "United Kingdom", uae: "United Arab Emirates", "united arab emirates": "United Arab Emirates", singapore: "Singapore", germany: "Germany", france: "France", canada: "Canada", australia: "Australia", china: "China", "hong kong": "Hong Kong", malaysia: "Malaysia", thailand: "Thailand", indonesia: "Indonesia", "sri lanka": "Sri Lanka", nepal: "Nepal", bangladesh: "Bangladesh", "south africa": "South Africa", netherlands: "Netherlands", italy: "Italy", spain: "Spain", japan: "Japan", "saudi arabia": "Saudi Arabia", qatar: "Qatar" };
const SYN = { bangalore: "Bengaluru", gurgaon: "Gurugram", bombay: "Mumbai", madras: "Chennai", calcutta: "Kolkata" };
const lc = s => s.toLowerCase();
// Only returns what the address text itself shows. Unknown parts stay blank (a wrong place is worse than a blank).
export function locate(addr) {
  const a = String(addr || ""); if (!a) return { country: "", state: "", city: "" };
  const parts = a.split(/[,\n]/).map(x => x.replace(/\b\d{5,6}(-\d{4})?\b/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  let country = "", state = "", city = "";
  for (let i = parts.length - 1; i >= 0 && !country; i--) { const c = COUNTRIES[lc(parts[i])]; if (c) country = c; }
  for (const s of STATES) if (new RegExp("\\b" + esc(s) + "\\b", "i").test(a)) { state = s; break; }
  let cityHit = ""; for (const c of CITIES) if (c.length > cityHit.length && new RegExp("\\b" + esc(c) + "\\b", "i").test(a)) cityHit = c; if (cityHit) city = SYN[lc(cityHit)] || cityHit;
  if (!country && (state || /\b[1-9]\d{5}\b/.test(a) && city)) country = "India";
  if (!state && city === "New Delhi" || city === "Delhi") state = "Delhi";
  if (city === "Mumbai" || city === "Pune" || city === "Nagpur" || city === "Thane" || city === "Navi Mumbai" || city === "Mira Road") state = state || "Maharashtra";
  if (city === "Chennai" || city === "Coimbatore") state = state || "Tamil Nadu";
  if (city === "Bengaluru") state = state || "Karnataka";
  if (city === "Hyderabad") state = state || "Telangana";
  if (city === "Kolkata") state = state || "West Bengal";
  if (city === "Ahmedabad" || city === "Surat" || city === "Vadodara") state = state || "Gujarat";
  if (["Gurugram", "Faridabad"].includes(city)) state = state || "Haryana";
  if (["Noida", "Greater Noida", "Lucknow", "Ghaziabad"].includes(city)) state = state || "Uttar Pradesh";
  if (city && !country) country = "India";
  return { country, state, city };
}
export const isAssoc = r => /\bassociat/i.test(`${r.name || ""} ${r.url || r.inputUrl || ""}`) || /\bassociations?\b/i.test(r.description || "") || r.assoc === true;
export function derive(r, kw) {
  if (r.status !== "ok") return r;
  const text = [r.name, r.description, ...(r.events?.list || []).map(e => e.v), (r.url || "").replace(/^https?:\/\/(www\.)?/, "").split(/[/.]/)[0]].join(" ");
  const hit = kwMatch(text, kw); const ks = kwScore(hit, kw);
  const bad = /(font-size|px;|[{}]|color:|\bclass=)/i;
  if (r.address?.v && bad.test(r.address.v)) r = { ...r, address: { v: "", c: 0, src: "rejected: page code, not an address" } };
  const out = { ...r, kw: hit, kscore: ks, assocFlag: isAssoc(r), loc: locate(r.address?.v) };
  const edited = (r.edited || []).includes("org");
  if (!edited && (r.events?.list || []).length) { out.org = "Yes"; out.orgNote = ""; }
  if (out.assocFlag) out.cat = "Association"; else out.cat = r.type === "Conference" ? "Conference" : "Exhibition";
  return out;
}
