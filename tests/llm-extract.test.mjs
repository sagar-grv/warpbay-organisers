import test from "node:test";
import assert from "node:assert/strict";
import { buildEvidence, validateExtraction, decisionFromExtraction, needsSecondOpinion, mergeExtractions, rankedCsv, blockedExtraction } from "../lib/llm-extract.js";
import { extractWithEnsemble } from "../lib/screen-ai.js";
import { evaluateEvidence } from "../lib/jobscan.js";
import { exportRows } from "../lib/screen-shared.js";

const page = (url, text, facts = {}) => ({ url, text, facts, events: [] });
const expoText = "Cold Chain Asia 2027. Book your stall. Organised by Olampia Exhibition Pvt. Ltd. Contact sales@olampiaexhibition.com or +91 9911962309. Unit 1916, Sector 32, Noida 201301 India. We organise B2B trade shows.";
const expoRaw = { company_name: "Cold Chain Asia", type: "Organizer (B2B trade show)", score: 85, organizer_name: "Olampia Exhibition Pvt. Ltd.", emails: ["sales@olampiaexhibition.com", "invented@fake.com"], phones: ["+91 9911962309", "+91 0000000000"], address: "Unit 1916, Sector 32, Noida 201301", city: "Noida", state: "Uttar Pradesh", country: "India", notes: "Stall booking open.", evidence_quote: "We organise B2B trade shows.", confidence: "high" };

test("validation drops invented contacts and flags email-domain-differs", () => {
  const x = validateExtraction(expoRaw, { url: "http://www.coldchainasia.com", evidenceText: expoText });
  assert.deepEqual(x.emails, ["sales@olampiaexhibition.com"]);
  assert.deepEqual(x.phones, ["+91 9911962309"]);
  assert.match(x.notes, /Email domain differs/);
  assert.equal(decisionFromExtraction(x).organizer, true);
});

test("agency auto-decided false, no manual verification", () => {
  const x = validateExtraction({ ...expoRaw, type: "Stall fabrication", score: 10, emails: [], phones: [] }, { url: "https://brainadzexhibits.com", evidenceText: expoText });
  const d = decisionFromExtraction(x);
  assert.equal(d.organizer, false); assert.equal(d.needsVerification, false);
});

test("grey zone triggers second opinion; clear cases do not", () => {
  assert.equal(needsSecondOpinion({ score: 92, type: "Organizer (B2B expo)", confidence: "high" }), false);
  assert.equal(needsSecondOpinion({ score: 60, type: "Media + Events", confidence: "medium" }), true);
  assert.equal(needsSecondOpinion({ score: 10, type: "Stall fabrication", confidence: "high" }), false);
});

test("ensemble: primary clear = 1 call; grey = second opinion; failure falls to next provider", async () => {
  const evidence = buildEvidence([page("http://www.coldchainasia.com/", expoText)]);
  let calls = [];
  const clear = await extractWithEnsemble({ url: "http://www.coldchainasia.com", evidence, extractFn: async name => { calls.push(name); return { data: expoRaw, usage: {} }; } });
  assert.equal(clear.usage.calls, 1); assert.equal(clear.extraction.score, 85);

  calls = [];
  const grey = { ...expoRaw, score: 60, type: "Media + Events", confidence: "medium" };
  const merged = await extractWithEnsemble({ url: "http://grey.example.com", evidence, extractFn: async name => { calls.push(name); return { data: calls.length === 1 ? grey : { ...grey, score: 70 }, usage: {} }; } });
  assert.equal(merged.usage.calls, 2); assert.equal(merged.extraction.score, 60); // disagreement across 65 threshold -> conservative

  calls = [];
  const recovered = await extractWithEnsemble({ url: "http://fail.example.com", evidence, extractFn: async name => { calls.push(name); if (calls.length < 3) throw new Error("HTTP 429"); return { data: expoRaw, usage: {} }; } });
  assert.equal(recovered.usage.calls, 3); assert.equal(recovered.extraction.score, 85);
});

test("merge disagreement keeps conservative score + low confidence", () => {
  const a = validateExtraction(expoRaw, { url: "http://x.com", evidenceText: expoText });
  const b = validateExtraction({ ...expoRaw, score: 30, type: "Event agency" }, { url: "http://x.com", evidenceText: expoText });
  const m = mergeExtractions(a, b);
  assert.equal(m.score, 30); assert.equal(m.confidence, "low");
});

test("evaluateEvidence LLM-first: verified without regex quote gate; blocked = low row", async () => {
  const pages = [page("http://www.coldchainasia.com/", expoText, { company: { value: "Cold Chain Asia", url: "http://www.coldchainasia.com/" } })];
  const r = await evaluateEvidence(pages, { mode: "ai", extractFn: async () => ({ data: expoRaw, usage: { inputTokens: 10, outputTokens: 5 } }) });
  assert.equal(r.organizer, true); assert.equal(r.extraction.score, 85); assert.equal(r.score, 85);
  assert.equal(r.fields.organiser, "Olampia Exhibition Pvt. Ltd.");

  const blocked = await evaluateEvidence([{ url: "https://dead.example.com/", error: "HTTP 403", errorCategory: "http", text: "", facts: {}, events: [] }], { mode: "ai", extractFn: async () => { throw new Error("should not be called"); } });
  assert.equal(blocked.organizer, false); assert.equal(blocked.extraction.score, 5); assert.equal(blocked.failed, undefined);
});

test("ranked export sorted by score desc with spec columns", () => {
  const jr = { job: { fields: [] }, rows: [
    { url: "https://a.com", status: "done", r: { extraction: { ...blockedExtraction("https://a.com", "dead"), score: 0, type: "Dead (domain for sale)" } } },
    { url: "http://www.coldchainasia.com", status: "done", r: { extraction: validateExtraction(expoRaw, { url: "http://www.coldchainasia.com", evidenceText: expoText }) } },
  ] };
  const { head, rows } = exportRows(jr, "ranked");
  assert.deepEqual(head, ["Website", "Company/Event Name", "Type", "Event Type", "Score", "Organizer Name", "Emails", "Phones", "Address", "City", "State", "Country", "Notes"]);
  assert.equal(rows[0][4], "85"); assert.equal(rows[1][4], "0"); assert.equal(rows[0][3], "B2B trade show");
  assert.match(rankedCsv(jr.rows), /^Website,Company\/Event Name,Type,Event Type,Score/);
});

test("parked/for-sale detected deterministically, no LLM call", async () => {
  const pages = [page("https://4expos.com/", "This domain is for sale. Buy this domain on GoDaddy.")];
  const r = await evaluateEvidence(pages, { mode: "ai", extractFn: async () => { throw new Error("LLM must not be called"); } });
  assert.equal(r.organizer, false); assert.equal(r.extraction.score, 0);
  assert.match(r.extraction.type, /Domain for sale/); assert.equal(r.ai.calls, 0);
});

test("live-test fixes: phone formats, name swap, country from address, https upgrade", async () => {
  const text = "Gifts World Expo. Organised by Mex Exhibitions Pvt. Ltd. Call 098765 43210 or 011-4155 1234. Address: Pragati Maidan, New Delhi 110001.";
  const x = validateExtraction({ company_name: "Mex Exhibitions Pvt. Ltd.", organizer_name: "Gifts World Expo", type: "Organizer (B2B expo)", score: 90, emails: [], phones: ["+91 98765 43210", "+91 11 4155 1234", "+91 99999 99999"], address: "Pragati Maidan, New Delhi 110001", city: "New Delhi", state: "Delhi", country: "UAE", notes: "", evidence_quote: "", confidence: "high" }, { url: "http://giftsworldexpo.com", evidenceText: text });
  assert.deepEqual(x.phones, ["+91 98765 43210", "+91 11 4155 1234"]);
  assert.equal(x.company_name, "Gifts World Expo");
  assert.equal(x.organizer_name, "Mex Exhibitions Pvt. Ltd.");
  assert.equal(x.country, "India");
  const { normalize } = await import("../lib/screen-shared.js");
  assert.deepEqual(normalize(["http://example.com/path"]).urls, ["https://example.com/path"]);
  const { upgradeHttps } = await import("../lib/crawl.js");
  assert.equal(upgradeHttps("http://example.com/a"), "https://example.com/a");
});

test("meta calibration: type/score bands clamped, de-obfuscated email candidate", () => {
  const org = validateExtraction({ ...expoRaw, type: "Organizer", score: 30 }, { url: "https://x.com", evidenceText: expoText });
  assert.ok(org.score >= 65);
  const agency = validateExtraction({ ...expoRaw, type: "Event agency", score: 85 }, { url: "https://x.com", evidenceText: expoText });
  assert.ok(agency.score <= 34);
  const media = validateExtraction({ ...expoRaw, type: "Media + Events", score: 90 }, { url: "https://x.com", evidenceText: expoText });
  assert.ok(media.score >= 50 && media.score <= 69);
  const ev = buildEvidence([page("https://x.com/", "Contact info [at] xevents [dot] com or call +91 98765 43210 for stall booking.")]);
  assert.ok(ev.candidates.emails.includes("info@xevents.com"));
  assert.ok(ev.text.includes("info@xevents.com"));
});

test("v3 calibration: producer portfolio and event-brand rescues, wedding stays low", () => {
  const producerText = "Our events: CIO Summit 2025, CIO Summit 2026, 5th edition. Upcoming conferences. Delegate registration open. Become a sponsor. Early bird delegate pass. Organised by Acme Media Pvt. Ltd. Contact events@acmemedia.com";
  const p = validateExtraction({ ...expoRaw, type: "Event agency", score: 25, emails: [], phones: [] }, { url: "https://acmemedia.com", evidenceText: producerText });
  assert.equal(p.type, "Organizer"); assert.ok(p.score >= 75);
  const brandText = "Gifts World Expo. Organised by Mex Exhibitions. Exhibit with us. Contact info@mexexhibits.com";
  const b = validateExtraction({ ...expoRaw, company_name: "Gifts World Expo", type: "Event agency", score: 25, emails: [], phones: [] }, { url: "https://giftsworldexpo.com", evidenceText: brandText });
  assert.equal(b.type, "Organizer"); assert.ok(b.score >= 80);
  const weddingText = "Wedding planner. Mehndi sangeet bridal decor. Our events are weddings. Book your stall at wedding expo 2026. Delegate registration.";
  const w = validateExtraction({ ...expoRaw, type: "Wedding planner", score: 25, emails: [], phones: [] }, { url: "https://weddings.example.com", evidenceText: weddingText });
  assert.ok(w.score <= 34);
  const councilText = "Export promotion council. India Pavilion at WHX Dubai 2026 trade fair. Exhibit at our pavilion. Sponsorship opportunities.";
  const c = validateExtraction({ ...expoRaw, type: "Industry association", score: 58, emails: [], phones: [] }, { url: "https://council.example.in", evidenceText: councilText });
  assert.ok(c.score >= 68);
});

test("v4 guards: service agency cap, media-primary cap, merge type consistency, contact backfill", () => {
  const agencyText = "Falcon Exhibitions is a B2B exhibitions management company. We offer turnkey services for exhibitions. Plan and execute all your event requirements. Client goals first. InfoComm India 2026, IND-Texpo 2027. Contact info@falconfirst.com +91 98765 43210";
  const a = validateExtraction({ ...expoRaw, company_name: "Falcon Exhibitions", type: "Organizer", score: 80, emails: [], phones: [] }, { url: "https://falconfirst.com", evidenceText: agencyText + "\nScraper contact candidates (from pages above): emails: info@falconfirst.com; phones: +91 98765 43210" });
  assert.equal(a.type, "Event agency"); assert.ok(a.score <= 30);
  assert.deepEqual(a.emails, ["info@falconfirst.com"]); assert.equal(a.phones.length, 1);
  const mediaText = "Express Computer digital magazine. Advertise with us. Submit press release. Latest news. Upcoming events: Oracle Tech Day 2026 summit.";
  const m = validateExtraction({ ...expoRaw, company_name: "Express Computer", type: "Organizer", score: 75, emails: [], phones: [] }, { url: "https://expresscomputer.in", evidenceText: mediaText });
  assert.equal(m.type, "Media + Events"); assert.ok(m.score >= 50 && m.score <= 62);
  const org = validateExtraction(expoRaw, { url: "http://x.com", evidenceText: expoText });
  const grey = validateExtraction({ ...expoRaw, type: "Media + Events", score: 58 }, { url: "http://x.com", evidenceText: expoText });
  const merged = mergeExtractions(org, grey);
  assert.equal(merged.type, "Media + Events"); assert.equal(merged.score, 58);
});
