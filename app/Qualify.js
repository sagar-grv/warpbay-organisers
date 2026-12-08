"use client";
import { useEffect, useState } from "react";
// Keyword qualification report: the 100 most recently scanned organisers with Yes/No counts, verdict,
// website domain matching and the upcoming-event page. Every verdict shows its reason.
const TONE = { "Next stage": "g", "Needs review": "f", No: "l" };
export default function Qualify() {
  const [d, setD] = useState(null); const [f, setF] = useState(""); const [err, setErr] = useState(""); const [x, setX] = useState("");
  useEffect(() => { fetch("/api/qualify").then(r => r.json()).then(setD).catch(() => setErr("Could not load the report. Try again.")); }, []);
  const rows = (d?.rows || []).filter(r => !f || r.verdict === f);
  return (<div><h1 className="vt">Qualification</h1><p className="vs">The 100 most recently scanned organisers, checked against the Yes and No keyword lists. More No than Yes is No. More Yes goes to the next stage. A tie is marked needs review. Each row shows why.</p>
    {err && <p className="vs" style={{ color: "var(--lo)" }}>{err}</p>}
    {d && <div className="bar">{[["", "All " + d.rows.length], ...["Next stage", "Needs review", "No"].map(k => [k, k + " " + (d.counts[k] || 0)])].map(([k, t]) => <button key={k} className={"btn" + (f === k ? " on" : "")} onClick={() => setF(k)}>{t}</button>)}</div>}
    {d && !d.rows.length && <div className="empty">Nothing qualified yet. Run a scan and the results land here.</div>}
    <div className="blist">{rows.map(r => <div key={r.url}><div className="brow" style={{ "--c": "minmax(0,1.6fr) 110px 90px minmax(0,1.3fr) minmax(0,1.2fr)", cursor: "pointer" }} onClick={() => setX(x === r.url ? "" : r.url)}>
      <div className="nm">{r.name}<small style={{ display: "block", color: "var(--mute)" }}>{r.why}</small></div>
      <span className={"sb " + (TONE[r.verdict] || "")}>{r.verdict}</span>
      <div className="cell">Yes {r.yes} · No {r.no}</div>
      <div className="cell">{r.domain || "-"}</div>
      <div className="cell">{r.upcoming ? <>Upcoming event: yes{r.upcomingPage && <> · <a href={r.upcomingPage} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>page</a></>}</> : "Upcoming event: no"}</div></div>
      {x === r.url && <div className="card" style={{ padding: 14, margin: "6px 0 10px" }}>
        <p className="vs" style={{ margin: "0 0 6px" }}><b>Yes keywords:</b> {r.yesHits.join(", ") || "none"}</p>
        <p className="vs" style={{ margin: "0 0 6px" }}><b>No keywords:</b> {Object.entries(r.noHits).map(([g, a]) => g + ": " + a.join(", ")).join(" | ") || "none"}</p>
        <p className="vs" style={{ margin: "0 0 6px" }}><b>Events:</b> {r.events.length ? r.events.slice(0, 8).map(e => e.name + " (" + e.timing + (e.date ? ", " + e.date : "") + ")").join("; ") : "none found"}</p>
        <p className="vs" style={{ margin: 0 }}><b>Event pages:</b> {r.eventPages.length ? r.eventPages.map(u => <a key={u} href={u} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 50)}</a>) : "none found"} · {r.pageCount} pages read</p></div>}</div>)}</div>
  </div>);
}
