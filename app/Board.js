"use client";
import { useEffect, useMemo, useState } from "react";
// The organiser board (whr-style): pick an organiser, see its competing events ranked by shared
// exhibitors, churn markers (who left for a rival) and prospects (who exhibits elsewhere but not there).
function Section({ n, t, children, empty }) {
  return <div className="card" style={{ padding: 16, marginBottom: 14 }}><h3 className="ch" style={{ marginTop: 0 }}>{n} · {t}</h3>{children || <p className="vs">{empty}</p>}</div>;
}

export default function Board({ rows, open }) {
  const [q, setQ] = useState(""); const [pick, setPick] = useState(null); const [d, setD] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const orgs = useMemo(() => rows.filter(r => r.status === "ok" && (r.events?.list || []).length && (!q || (r.name + " " + r.url).toLowerCase().includes(q.toLowerCase()))).slice(0, 8), [rows, q]);
  const load = async o => { setBusy(true); setErr(""); setPick(o); setD(null); try { const r = await fetch("/api/board?url=" + encodeURIComponent(o.inputUrl)); const j = await r.json(); if (!r.ok) throw new Error(j.error || "Could not load"); setD(j); } catch (e) { setErr("Could not load the board. Try again."); } setBusy(false); };
  const S = ({ n, t, children, empty }) => <div className="card" style={{ padding: 16, marginBottom: 14 }}><h3 className="ch" style={{ marginTop: 0 }}>{n} · {t}</h3>{children || <p className="vs">{empty}</p>}</div>;
  return (<div><h1 className="vt">Organiser board</h1><p className="vs">Pick an organiser to see its competing events ranked by shared exhibitors, who lapsed to a rival, and who exhibits in the category but not with them. Built only from exhibitor lists our scanner found on their own sites.</p>
    <div className="bar"><label className="search"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="var(--mute)" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg><input placeholder="Search an organiser with events" value={q} onChange={e => setQ(e.target.value)} /></label></div>
    {q && !pick && <div className="blist" style={{ marginBottom: 14 }}>{orgs.map(o => <div key={o.inputUrl} className="brow" style={{ "--c": "minmax(0,2fr) minmax(0,1fr) auto" }} onClick={() => load(o)}><div className="nm">{o.name}</div><div className="cell">{(r => r.length + " event" + (r.length === 1 ? "" : "s"))(o.events.list)}</div><div className="cell"><button className="btn">Open board</button></div></div>)}{!orgs.length && <div className="empty">No organiser with events matches.</div>}</div>}
    {pick && <p className="vs" style={{ margin: "4px 0 12px" }}><button className="btn" onClick={() => { setPick(null); setD(null); }}>{"\u2039"} Change organiser</button> <b style={{ fontSize: 16 }}>{pick.name}</b> {busy && "Loading\u2026"}</p>}
    {err && <p className="vs" style={{ color: "var(--lo)" }}>{err}</p>}
    {d && <>
      {d.coverage.events > 0 && d.coverage.eventsWithLists === 0 && <div className="card" style={{ padding: 16, marginBottom: 14 }}><p className="vs" style={{ margin: 0 }}>No exhibitor lists scanned for this organiser&apos;s events yet. Run a fresh scan of their site - new scans now read exhibitor-list pages automatically.</p></div>}
      <Section n="01" t="COMPETING EVENTS · RANKED BY SHARED EXHIBITORS" empty={"No competing events found yet. They appear once a rival event's exhibitor list has been scanned."}>
        {!!d.competing.length && <div className="blist">{d.competing.map((c, i) => <div key={i} className="brow" style={{ "--c": "40px minmax(0,1.6fr) minmax(0,1.4fr) 90px" }}><span className="cell">{String(i + 1).padStart(2, "0")}</span><div className="nm">{c.event}<small style={{ display: "block", color: "var(--mute)" }}>{c.organiser}{c.date ? " · " + c.date : ""}</small></div><div className="cell">{(c.exhibitors || []).slice(0, 3).join(", ")}{c.shared > 3 ? " +" + (c.shared - 3) : ""}</div><span className="sb g">{c.shared} shared</span></div>)}</div>}
      </Section>
      <Section n="02" t="CHURN MARKERS · LAPSED AND SEEN ELSEWHERE" empty="No lapsed exhibitors spotted at rival events.">
        {!!d.churn.length && <div className="blist">{d.churn.map((c, i) => <div key={i} className="brow" style={{ "--c": "minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1.4fr)" }}><div className="nm">{c.company}</div><div className="cell">lapsed · {c.wasAt}</div><div className="cell">seen at · {c.nowAt}</div></div>)}</div>}
      </Section>
      <Section n="03" t="PROSPECTS · EXHIBITS IN THE CATEGORY, NOT WITH THEM" empty="No prospects yet - they show up once more exhibitor lists are scanned.">
        {!!d.prospects.length && <div className="blist">{d.prospects.map((p, i) => <div key={i} className="brow" style={{ "--c": "minmax(0,1.6fr) minmax(0,1.4fr)" }}><div className="nm">{p.company}</div><div className="cell">{p.seenAt}{p.organiser ? " · " + p.organiser : ""}</div></div>)}</div>}
      </Section>
    </>}
  </div>);
}

