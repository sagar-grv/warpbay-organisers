"use client";
import { useEffect, useState } from "react";
// Keyword qualification report: the 100 most recently scanned organisers with Yes/No counts, verdict,
// website domain matching and the upcoming-event page. Every verdict shows its reason.
const TONE = { "Next stage": "g", "Needs review": "f", No: "l" };
export default function Qualify() {
  const [d, setD] = useState(null); const [f, setF] = useState(""); const [err, setErr] = useState(""); const [x, setX] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  const load = () => fetch("/api/qualify").then(r => r.json()).then(setD).catch(() => setErr("Could not load the report. Try again."));
  
  const runAll = async () => { setBusy(true); setMsg(""); window.__wbStop = false; let left = d?.pending || 0; try { while (left > 0 && !window.__wbStop) { const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => fetch("/api/qualify?n=5&slot=" + i, { method: "POST" }).then(r => r.json()).catch(() => ({ error: "x" })))); const ok = rs.filter(j => !j.error); const done = ok.reduce((a, j) => a + (j.done || 0), 0); if (!done) { setMsg("Nothing more could be read, or the server was busy. Press again to continue."); break; } const j = await (await fetch("/api/qualify")).json(); setD(j); left = j.pending; setMsg(`${j.total - j.pending} of ${j.total} checked. ${j.pending} left. Batch of 50 sites (10 calls of 5 in parallel).`); } } catch { setMsg("Run stopped. Press again to continue where it left off."); } setBusy(false); };
  const run = async () => { setBusy(true); setMsg(""); try { const j = await (await fetch("/api/qualify?n=5", { method: "POST" })).json(); setMsg(j.error || `Checked ${j.done}. ${j.remaining} left in the queue.`); await load(); } catch { setMsg("Run failed. Try again."); } setBusy(false); };
  useEffect(() => { fetch("/api/qualify").then(r => r.json()).then(setD).catch(() => setErr("Could not load the report. Try again.")); }, []);
  const rows = (d?.rows || []).filter(r => !f || (f === "Irrelevant" ? r.irrelevant : r.verdict === f && !r.irrelevant));
  return (<div><h1 className="vt">Qualification</h1><p className="vs">The 100 most recently scanned organisers, checked against the Yes and No keyword lists. More No than Yes is No. More Yes goes to the next stage. A tie is marked needs review. Each row shows why.</p>
    {d && <div className="bar"><button className="btn" disabled={busy || !d.pending} onClick={run}>{busy ? "Checking 5 sites..." : `Qualify next 5 (${d.pending} waiting)`}</button><button className="btn" disabled={busy || !d.pending} onClick={runAll} style={{ marginLeft: 8 }}>Run batches of 50</button>{busy && <button className="btn" onClick={() => { window.__wbStop = true; }} style={{ marginLeft: 8 }}>Pause</button>}{d.total > 0 && <div style={{ height: 6, background: "var(--line, #e5e5e5)", borderRadius: 3, margin: "8px 0", maxWidth: 420 }}><div style={{ height: 6, width: Math.round(100 * (d.total - d.pending) / d.total) + "%", background: "var(--ink, #111)", borderRadius: 3 }} /></div>}{msg && <span className="vs" style={{ marginLeft: 10 }}>{msg}</span>}</div>}
    {err && <p className="vs" style={{ color: "var(--lo)" }}>{err}</p>}
    {d && <div className="bar">{[["", "All " + d.rows.length], ...["Next stage", "Needs review", "No", "Irrelevant"].map(k => [k, k + " " + (d.counts[k] || 0)])].map(([k, t]) => <button key={k} className={"btn" + (f === k ? " on" : "")} onClick={() => setF(k)}>{t}</button>)}</div>}
    {d && !d.rows.length && <div className="empty">Nothing qualified yet. Run a scan and the results land here.</div>}
    <div className="blist">{rows.map(r => <div key={r.url}><div className="brow" style={{ "--c": "minmax(0,1.6fr) 110px 90px minmax(0,1.3fr) minmax(0,1.2fr)", cursor: "pointer" }} onClick={() => setX(x === r.url ? "" : r.url)}>
      <div className="nm">{r.name}<small style={{ display: "block", color: "var(--mute)" }}>{r.why}</small></div>
      <span className={"sb " + (TONE[r.verdict] || "")}>{r.irrelevant && r.verdict !== "No" ? "Irrelevant" : r.verdict}{r.score != null && <small style={{ display: "block" }}>score {r.score}</small>}</span>
      <div className="cell">Yes {r.yes} · No {r.no}</div>
      <div className="cell">{r.domain || "-"}</div>
      <div className="cell">{r.upcoming ? <>Upcoming event: yes{r.upcomingPage && <> · <a href={r.upcomingPage} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>page</a></>}</> : "Upcoming event: no"}</div></div>
      {x === r.url && <div className="card" style={{ padding: 14, margin: "6px 0 10px" }}>
        {r.irrelevant && <p className="vs" style={{ margin: "0 0 6px" }}><b>Flagged irrelevant, excluded from the qualified list.</b> {r.verdict === "No" ? "Verdict is No." : "Score is below the minimum of 30."}</p>}
        {r.meta && <p className="vs" style={{ margin: "0 0 6px" }}><b>Overview:</b> {r.meta.title}. {r.meta.overview}</p>}
        {r.scoreParts && <p className="vs" style={{ margin: "0 0 6px" }}><b>Score:</b> upcoming events {r.scoreParts.upcoming}/25 · event pages {r.scoreParts.eventPages}/25 · event details {r.scoreParts.details}/25 · working links {r.scoreParts.links}/25</p>}
        {r.similar && <p className="vs" style={{ margin: "0 0 6px" }}><b>Closest marked organiser:</b> {r.similar.name} ({r.similar.pct}% match on keywords and description)</p>}
        {r.boothShows.length > 0 && <p className="vs" style={{ margin: "0 0 6px" }}><b>Shows this booth builder attends:</b> {r.boothShows.map(e => e.name).slice(0, 8).join("; ")}</p>}
        <p className="vs" style={{ margin: "0 0 6px" }}><b>Yes keywords:</b> {r.yesHits.join(", ") || "none"}</p>
        <p className="vs" style={{ margin: "0 0 6px" }}><b>No keywords:</b> {Object.entries(r.noHits).map(([g, a]) => g + ": " + a.join(", ")).join(" | ") || "none"}</p>
        <p className="vs" style={{ margin: "0 0 6px" }}><b>Events:</b> {r.events.length ? r.events.slice(0, 8).map(e => e.name + " (" + e.timing + (e.date ? ", " + e.date : "") + ")").join("; ") : "none found"}</p>
        <p className="vs" style={{ margin: 0 }}><b>Event pages:</b> {r.eventPages.length ? r.eventPages.map(u => <a key={u} href={u} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 50)}</a>) : "none found"} · {r.pageCount} pages read</p></div>}</div>)}</div>
  </div>);
}
