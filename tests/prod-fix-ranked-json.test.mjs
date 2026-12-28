import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildEvidence, decisionFromExtraction, deterministicExtraction, rankedRows, sanitizeRankedNotes } from "../lib/llm-extract.js";
import { configuredProviders, extractWithEnsemble, openAiStyleBody, parseExtractionJson } from "../lib/screen-ai.js";
import { evaluateEvidence } from "../lib/jobscan.js";

const page = (url, text, facts = {}) => ({ url, text, facts, events: [] });
const expoRaw = { company_name: "Cold Chain Asia", type: "Organizer", event_type: "B2B trade show", score: 85, organizer_name: "Olampia Exhibition Pvt. Ltd.", emails: [], phones: [], address: "", city: "Noida", state: "", country: "India", notes: "Stall booking open.", evidence_quote: "", confidence: "high" };
const expoText = "Cold Chain Asia 2027. Book your stall. Organised by Olampia Exhibition Pvt. Ltd. We organise B2B trade shows.";

test("ranked export is the obvious default in Jobs UI; reuseRecent defaults off", async () => {
  const jobs = await readFile(new URL("../app/Jobs.js", import.meta.url), "utf8");
  assert.match(jobs, /Download ranked Excel/);
  assert.match(jobs, /Ranked CSV/);
  assert.match(jobs, /href\("ranked","xlsx"\)/);
  assert.match(jobs, /href\("ranked","csv"\)/);
  assert.match(jobs, /useState\("ranked"\)/);
  assert.match(jobs, /useState\("xlsx"\)/);
  assert.ok(jobs.indexOf('value="ranked"') < jobs.indexOf('value="all"'), "ranked option first");
  assert.match(jobs, /Ranked organiser sheet \(exact format\)/);
  assert.match(jobs, /const \[reuseRecent,setReuseRecent\]=useState\(false\)/);
  const directory = await readFile(new URL("../app/LeadDirectory.js", import.meta.url), "utf8");
  assert.match(directory, /Export company directory part/);
  assert.match(directory, /not the ranked organiser sheet/);
  const worker = await readFile(new URL("../scripts/screen-worker.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /ai\?\.failed[^\n]*failed:true/);
});

test("parseExtractionJson: fences, prose, nested braces in strings, trailing commas, control chars, truncation", () => {
  assert.deepEqual(parseExtractionJson('```json\n{"type":"Organizer","score":85,}\n```'), { type: "Organizer", score: 85 });
  const prose = 'Here is the result {not json} then: {"type":"Organizer","score":85,"notes":"uses {braces} and \\"quotes\\"",} hope that helps';
  assert.equal(parseExtractionJson(prose).notes, 'uses {braces} and "quotes"');
  assert.equal(parseExtractionJson('{"type":"Organizer","score":85,"notes":"line1\nline2\ttab"}').notes, "line1\nline2\ttab");
  assert.deepEqual(parseExtractionJson('{"type":"Organizer","score":85,"emails":["a@b.com"'), { type: "Organizer", score: 85, emails: ["a@b.com"] });
  assert.throws(() => parseExtractionJson("no json here"), /no JSON/);
  assert.throws(() => parseExtractionJson(""), /no JSON/);
});

test("nemotron payload disables thinking; other providers/models do not get the kwarg", () => {
  const body = openAiStyleBody({ provider: "nvidia", model: "nvidia/nemotron-3.5-lightning-30b-a3b", prompt: "p", system: "s" });
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.equal(openAiStyleBody({ provider: "compat", model: "nvidia/nemotron-3.5-lightning-30b-a3b", prompt: "p", system: "s" }).chat_template_kwargs, undefined);
  assert.equal(openAiStyleBody({ provider: "nvidia", model: "meta/llama-3.1-70b", prompt: "p", system: "s" }).chat_template_kwargs, undefined);
});

test("NVIDIA_MODELS expands into primary+fallback providers in ensemble order", () => {
  const keys = ["NVIDIA_API_KEY", "NVIDIA_MODELS", "GEMINI_API_KEY", "AI_COMPAT_KEY", "AI_COMPAT_BASE", "SCREEN_LLM_ORDER"];
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    process.env.NVIDIA_API_KEY = "dummy";
    process.env.NVIDIA_MODELS = "model-a,model-b";
    delete process.env.GEMINI_API_KEY; delete process.env.AI_COMPAT_KEY; delete process.env.AI_COMPAT_BASE;
    delete process.env.SCREEN_LLM_ORDER;
    assert.deepEqual(configuredProviders(), ["nvidia:model-a", "nvidia:model-b"]);
    delete process.env.NVIDIA_MODELS;
    assert.equal(configuredProviders().length, 2, "default pair gives a fallback model");
    assert.match(configuredProviders()[0], /nemotron/);
  } finally {
    for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; }
  }
});

test("ensemble retries same provider once on no-JSON with shorter JSON-only prompt", async () => {
  const evidence = buildEvidence([page("https://retry.example.com/", expoText + " filler".repeat(3000))]);
  const seen = [];
  const out = await extractWithEnsemble({
    url: "https://retry.example.com", evidence,
    extractFn: async (name, prompt) => {
      seen.push({ name, prompt });
      if (seen.length === 1) throw new Error("provider returned no JSON");
      return { data: expoRaw, usage: { inputTokens: 3, outputTokens: 2 } };
    },
  });
  assert.equal(out.extraction.score, 85);
  assert.equal(out.usage.calls, 2);
  assert.equal(seen[0].name, seen[1].name, "same provider retried");
  assert.ok(seen[1].prompt.length < seen[0].prompt.length, "retry prompt shorter");
  assert.match(seen[1].prompt, /Return JSON only/);
});

test("ensemble retries same provider once on invalid extraction shape", async () => {
  const evidence = buildEvidence([page("https://invalid.example.com/", expoText)]);
  let calls = 0;
  const out = await extractWithEnsemble({
    url: "https://invalid.example.com", evidence,
    extractFn: async () => { calls++; return { data: calls === 1 ? { bogus: true } : expoRaw, usage: {} }; },
  });
  assert.equal(calls, 2);
  assert.equal(out.extraction.type, "Organizer");
});

test("decisionFromExtraction never returns organizer null", () => {
  for (const x of [null, undefined, { type: "Media + Events", score: 60, confidence: "low", notes: "mixed" }, { type: "Organizer", score: 55, confidence: "low", notes: "grey" }]) {
    const d = decisionFromExtraction(x);
    assert.equal(d.organizer, false);
    assert.equal(d.needsVerification, false);
  }
});

test("LLM failure: deterministic clean row, organizer never null, no error text", async () => {
  const fail = async () => { throw new Error("provider returned no JSON"); };
  const undecided = await evaluateEvidence(
    [page("https://generic.example.com/", "Welcome to our company website. We provide business solutions and services to clients across India. Contact hello@generic.example.com", { company: { value: "Generic Co", url: "https://generic.example.com/" }, email: { value: "hello@generic.example.com", url: "https://generic.example.com/" } })],
    { mode: "ai", extractFn: fail },
  );
  assert.equal(undecided.organizer, false);
  assert.equal(undecided.failed, undefined);
  assert.equal(undecided.ai.failed, true);
  assert.ok(undecided.ai.calls > 0, "usage accounting kept on failure");
  assert.equal(undecided.extraction.type, "Not checked");
  assert.equal(undecided.extraction.score, 35);
  assert.equal(undecided.extraction.notes, "Site read but automatic scoring was unavailable; ranked low.");
  assert.equal(undecided.reason, undecided.extraction.notes);
  assert.doesNotMatch(JSON.stringify([undecided.reason, undecided.extraction.notes]), /LLM|provider|no JSON|failed/i);
  assert.equal(undecided.extraction.company_name, "Generic Co");

  const organiser = await evaluateEvidence(
    [page("https://org.example.com/", "We organise exhibitions and conferences across India. Book your stall at our next expo.")],
    { mode: "ai", extractFn: fail },
  );
  assert.equal(organiser.organizer, true);
  assert.equal(organiser.extraction.type, "Organizer");
  assert.equal(organiser.extraction.score, 72);

  const agency = await evaluateEvidence(
    [page("https://wed.example.com/", "We are a wedding planner for mehndi, sangeet and bridal celebrations.")],
    { mode: "ai", extractFn: fail },
  );
  assert.equal(agency.organizer, false);
  assert.equal(agency.extraction.type, "Wedding planner");
  assert.equal(agency.extraction.score, 25);
});

test("redirect to another domain in AI mode ranks low, not null", async () => {
  const r = await evaluateEvidence(
    [{ url: "https://someone-else.example.com/", external: true, text: "We organise exhibitions", facts: {}, events: [] }],
    { mode: "ai", extractFn: async () => { throw new Error("must not be called"); } },
  );
  assert.equal(r.organizer, false);
  assert.equal(r.extraction.type, "Not checked");
  assert.ok(r.extraction.score <= 5);
  assert.match(r.extraction.notes, /redirected to a different domain; ranked low/);
});

test("rankedRows sanitizes error notes, failed rows clean, rules rows derive type/score", () => {
  const rows = rankedRows([
    { url: "https://failed.example.com", status: "failed", error: "provider HTTP 503", r: null },
    { url: "https://true.example.com", status: "done", r: { organizer: true, reason: "Explicit organiser identity. LLM extraction failed: provider returned no JSON", fields: { company: "True Expo", organiser: "True Events Pvt. Ltd.", email: "a@true.example.com", phone: "+91 9000000000", city: "Pune", country: "India" } } },
    { url: "https://false.example.com", status: "done", r: { organizer: false, reason: "Explicit service-provider role.", fields: { company: "Wed Co", description: "wedding planner" } } },
    { url: "https://null.example.com", status: "done", r: { organizer: null, reason: "LLM extraction failed: invalid extraction JSON", fields: { company: "Null Co" } } },
    { url: "https://x.example.com", status: "done", r: { organizer: false, extraction: { website: "https://x.example.com", company_name: "X", type: "Event agency", event_type: "", score: 25, organizer_name: "", emails: [], phones: [], address: "", city: "", state: "", country: "", notes: "Client events only. LLM extraction failed: provider returned no JSON" } } },
  ]);
  const byUrl = Object.fromEntries(rows.map(r => [r[0], r]));
  assert.deepEqual([byUrl["https://failed.example.com"][2], byUrl["https://failed.example.com"][4], byUrl["https://failed.example.com"][12]], ["Not checked", 5, "Site could not be read."]);
  assert.deepEqual([byUrl["https://true.example.com"][2], byUrl["https://true.example.com"][4]], ["Organizer", 72]);
  assert.equal(byUrl["https://true.example.com"][1], "True Expo");
  assert.equal(byUrl["https://true.example.com"][6], "a@true.example.com");
  assert.doesNotMatch(byUrl["https://true.example.com"][12], /LLM|provider|no JSON/i);
  assert.deepEqual([byUrl["https://false.example.com"][2], byUrl["https://false.example.com"][4]], ["Wedding planner", 25]);
  assert.deepEqual([byUrl["https://null.example.com"][2], byUrl["https://null.example.com"][4]], ["Not checked", 35]);
  assert.equal(byUrl["https://null.example.com"][12], "Site read but automatic scoring was unavailable; ranked low.");
  assert.equal(byUrl["https://x.example.com"][12], "Client events only.");
  assert.ok(rows.every(r => r[2] !== "Not scored (rules mode)" && r[4] !== 0));
  assert.equal(sanitizeRankedNotes("provider HTTP 429", "fallback"), "fallback");
  assert.equal(deterministicExtraction({ url: "https://a.example.com", organizer: null }).score, 35);
});

test("all-fields export is labelled internal debug and ranked stays first", async () => {
  const jobs = await readFile(new URL("../app/Jobs.js", import.meta.url), "utf8");
  assert.match(jobs, /Internal debug — all fields \(not for sharing\)/);
  assert.ok(jobs.indexOf('value="ranked"') < jobs.indexOf('value="all"'));
});
