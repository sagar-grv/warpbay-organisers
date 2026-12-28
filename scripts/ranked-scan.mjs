#!/usr/bin/env node
// Tonight's test path: URL list -> ranked CSV in the exact spec format.
// Usage:
//   SCREEN_LLM_FIRST=1 NVIDIA_API_KEY=... GEMINI_API_KEY=... \
//   node --env-file-if-exists=.env.local scripts/ranked-scan.mjs urls.txt ranked.csv
// urls.txt: one URL per line (or comma/space separated). Deduped by origin.
import { readFile, writeFile } from "node:fs/promises";
import { jobScan } from "../lib/jobscan.js";
import { rankedCsv } from "../lib/llm-extract.js";
import { aiConfigured, configuredProviders } from "../lib/screen-ai.js";
import { normalize } from "../lib/screen-shared.js";

const [input, output = "ranked.csv"] = process.argv.slice(2);
if (!input) { console.error("Usage: node scripts/ranked-scan.mjs <urls.txt> [ranked.csv]"); process.exit(1); }
if (!aiConfigured()) { console.error("No LLM provider configured. Set NVIDIA_API_KEY and/or GEMINI_API_KEY and/or AI_COMPAT_KEY+AI_COMPAT_BASE; unset SCREEN_FREE_MODE and do not run on Vercel (freeMode disables AI)."); process.exit(1); }
console.error("Providers (primary first):", configuredProviders().join(", "));

const { urls, bad } = normalize((await readFile(input, "utf8")).split(/[\s,]+/));
if (bad.length) console.error("Skipped invalid:", bad.join(", "));
const concurrency = Math.max(1, Math.min(10, Number(process.env.SCREEN_SCAN_CONCURRENCY) || 5));
const rows = new Array(urls.length);
let next = 0, calls = 0, inTok = 0, outTok = 0;
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (next < urls.length) {
    const i = next++, url = urls[i];
    try {
      const r = await jobScan(url, { depth: 2, mode: "ai" });
      rows[i] = { url, r };
      calls += r.ai?.calls || 0; inTok += r.ai?.inputTokens || 0; outTok += r.ai?.outputTokens || 0;
      console.error(`${i + 1}/${urls.length} ${url} -> ${r.extraction?.type || r.reason} (${r.extraction?.score ?? "-"})`);
    } catch (e) {
      rows[i] = { url, r: { failed: true, reason: String(e.message).slice(0, 200) } };
      console.error(`${i + 1}/${urls.length} ${url} FAILED ${e.message}`);
    }
  }
}));
await writeFile(output, rankedCsv(rows));
console.error(`Wrote ${output}: ${rows.length} rows, ${calls} LLM calls, tokens in=${inTok} out=${outTok}`);
