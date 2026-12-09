"use client";
import { useEffect, useState } from "react";
import { emit } from "./task";
// Minimal CSV parser (quotes, commas, newlines).
export function parse(t) { const rows = []; let r = [], c = "", q = false; t = t.replace(/^\uFEFF/, ""); for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; r.push(c); c = ""; if (r.some(x => x.trim())) rows.push(r); r = []; } else c += ch; } r.push(c); if (r.some(x => x.trim())) rows.push(r); return rows; }
const SAMPLE = "website,organiser name\nhttps://example-expo.com,Example Expo Pvt Ltd\nexample-summit.org,Example Summit\n";
export default function Importer({ onDone }) {
  const [data, setData] = useState(null); const [col, setCol] = useState(0); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false); const [fname, setFname] = useState("");
  const load = async f => { if (!f) return; setFname(f.name); setMsg(""); const rows = parse(await f.text()); if (rows.length < 1) { setMsg("That file is empty."); return; } const head = rows[0].map(x => x.toLowerCase()); let g = head.findIndex(h => /(url|website|site|domain|web)/.test(h)); if (g < 0) g = rows[0].findIndex((_, i) => rows.slice(1, 6).some(r => /\./.test(r[i] || ""))); setCol(Math.max(0, g)); setData(rows); };
  const hasHead = data && data[0].some(h => /[a-z]/i.test(h)) && !/\./.test(data[0][col] || "");
  const urls = data ? data.slice(hasHead ? 1 : 0).map(r => (r[col] || "").trim()).filter(Boolean) : [];
  useEffect(() => { if (busy) emit("import", "Import", "running", "Sending " + urls.length + " sites to the sheet\u2026"); else if (msg) emit("import", "Import", /^Imported/.test(msg) ? "done" : "error", msg); }, [busy, msg]);
  const go = async () => { setBusy(true); setMsg(""); try { let added = 0, valid = 0, skipped = 0, err = ""; for (let i = 0; i < urls.length && !err; i += 500) { setMsg(`Importing ${Math.min(i + 500, urls.length)} of ${urls.length}...`); const r = await (await fetch("/api/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ urls: urls.slice(i, i + 500), source: "csv:" + fname }) })).json(); if (r.error) err = r.error; else { added += r.added; valid += r.valid; skipped += r.skipped; } } setMsg(err ? err : `Imported ${added} new site${added === 1 ? "" : "s"} (${valid} valid, ${skipped} already in the list). Press Scan all to process them.`); if (!err) { onDone && onDone(); setData(null); } } catch { setMsg("Import failed. Try again."); } finally { setBusy(false); } };
  const sample = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([SAMPLE], { type: "text/csv" })); a.download = "warpbay-import-sample.csv"; a.click(); };
  return (<div><h1 className="vt">Import</h1><p className="vs">Add organiser websites from a CSV file. They are stored in a separate tab (App Imports), your original sheet is never changed, and they join the next scan.</p>
    <div className="card" style={{}}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}><label className="btn pri" style={{ cursor: "pointer" }}>Choose CSV file<input id="csvfile" type="file" accept=".csv,text/csv" hidden onChange={e => load(e.target.files[0])} /></label><button className="btn" onClick={sample}>Download sample format</button></div>
      {!data && <p className="vs" style={{ margin: 0 }}>One website per row. A header row is optional. Pick which column holds the website after choosing a file.</p>}
      {data && <><p style={{ margin: "0 0 10px" }}><b>{fname}</b>: {data.length - (hasHead ? 1 : 0)} rows. Website column:{" "}<select value={col} onChange={e => setCol(+e.target.value)}>{data[0].map((h, i) => <option key={i} value={i}>{hasHead ? h || "Column " + (i + 1) : "Column " + (i + 1)}</option>)}</select></p>
        <div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--mute)", marginBottom: 12 }}>{urls.slice(0, 5).map((u, i) => <div key={i}>{u}</div>)}{urls.length > 5 && <div>and {urls.length - 5} more</div>}</div>
        <button className="btn pri" disabled={busy || !urls.length} onClick={go}>{busy ? "Importing\u2026" : `Import ${urls.length} sites`}</button></>}
      {msg && <p id="importmsg" style={{ margin: "14px 0 0" }}>{msg}</p>}
    </div></div>);
}
