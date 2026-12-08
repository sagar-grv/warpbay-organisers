"use client";
import { useEffect, useMemo, useState } from "react";
import { emit } from "./task";
import { band, bandLabel } from "../lib/icp.js";
const STAGE_T = { new: "New", scanning: "Scanning", qualified: "Qualified", contacted: "Contacted", replied: "Replied" };
const STAGE_D = { new: "Suggestions and fresh scans, not yet qualified", scanning: "Added to the scan list, waiting to be read", qualified: "Scanned organisers, ranked by fit", contacted: "Outreach sent", replied: "Answered" };
const W_LBL = { wOrg: "Confirmed organiser", wEvents: "Upcoming events", wEmail: "Contact email", wPhone: "Phone", wAddress: "Office address", wQuality: "Data quality bonus" };
export default function Leads() {
  const [d, setD] = useState(null); const [open, setOpen] = useState(null); const [stage, setStage] = useState("qualified"); const [q, setQ] = useState(""); const [icpOpen, setIcpOpen] = useState(false); const [icp, setIcp] = useState(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  const load = () => fetch("/api/leads").then(r => r.json()).then(j => { setD(j); setIcp(j.icp); }).catch(() => {});
  useEffect(() => { load(); }, []);
  useEffect(() => { if (busy) emit("leads", "Leads", "running", "Updating\u2026"); else if (msg) emit("leads", "Leads", "done", msg); }, [busy, msg]);
  const leads = d?.leads || [];
  const counts = useMemo(() => { const c = { new: 0, scanning: 0, qualified: 0, contacted: 0, replied: 0 }; for (const l of leads) c[l.stage] = (c[l.stage] || 0) + 1; return c; }, [leads]);
  const shown = useMemo(() => { const s = q.toLowerCase(); return leads.filter(l => l.stage === stage && (!s || (l.name + " " + l.url + " " + (l.email || "") + " " + (l.place || "")).toLowerCase().includes(s))).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)); }, [leads, stage, q]);
  const move = async (l, st) => { setBusy(true); setMsg(""); try { const r = await fetch("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: l.url, stage: st }) }); const j = await r.json().catch(() => ({})); if (!r.ok) { setMsg(j.error || "Update failed. Try again."); return; } setMsg(l.name + " moved to " + STAGE_T[st]); setOpen(null); await load(); } catch { setMsg("Update failed. Try again."); } finally { setBusy(false); } };
  const saveIcp = async () => { setBusy(true); setMsg(""); try { const r = await (await fetch("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ icp }) })).json(); if (r.icp) { setIcp(r.icp); setMsg("Scoring updated."); await load(); } } catch { setMsg("Save failed. Try again."); } finally { setBusy(false); } };
  if (!d) return <div><h1 className="vt">Leads</h1><p className="vs">Loading\u2026</p></div>;
  const totalW = icp ? ["wOrg", "wEvents", "wEmail", "wPhone", "wAddress", "wQuality"].reduce((a, k) => a + (+icp[k] || 0), 0) : 100;
  return (<div><h1 className="vt">Leads</h1><p className="vs">Your outreach pipeline. Every organiser is scored against your ideal customer profile, with the reasons shown. Stages: from a new suggestion to a replied contact.</p>
    <div className="kpis">{["new", "scanning", "qualified", "contacted", "replied"].map(k => <button key={k} className={"kpi kpib" + (stage === k ? " on" : "")} onClick={() => setStage(k)}><b>{counts[k] || 0}</b><span>{STAGE_T[k]}</span><small>{STAGE_D[k]}</small></button>)}</div>
    <button className="guidebtn" onClick={() => setIcpOpen(v => !v)}>{icpOpen ? "\u25be Hide the scoring profile" : "\u25b8 How leads are scored (your ideal customer profile)"}</button>
    {icpOpen && icp && <div className="guide"><p><b>Ideal customer profile.</b> Points add up to {totalW}. A score of 70 or more is a strong fit. Weights save to the App Settings tab.</p>
      <div className="icpw">{["wOrg", "wEvents", "wEmail", "wPhone", "wAddress", "wQuality"].map(k => <label key={k} className="icpr"><span>{W_LBL[k]}</span><input type="number" min="0" max="100" value={icp[k]} onChange={e => setIcp({ ...icp, [k]: e.target.value })} /></label>)}</div>
      <div className="icpw"><label className="opt"><input type="checkbox" checked={!!icp.requireEvents} onChange={e => setIcp({ ...icp, requireEvents: e.target.checked })} />Require an upcoming event</label>
        <label className="opt"><input type="checkbox" checked={!!icp.requireEmail} onChange={e => setIcp({ ...icp, requireEmail: e.target.checked })} />Require a contact email</label>
        <button className="btn pri" disabled={busy} onClick={saveIcp}>Save scoring</button></div></div>}
    <div className="bar"><label className="search"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="var(--mute)" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg><input placeholder={"Search " + STAGE_T[stage].toLowerCase() + " leads"} value={q} onChange={e => setQ(e.target.value)} /></label><span className="tsub">{shown.length} {shown.length === 1 ? "lead" : "leads"}</span></div>
    <div className="cardg">{shown.slice(0, 120).map(l => <div key={l.url} className="oc ldc" onClick={() => setOpen(l)}>
      <div className="oct"><b>{l.name}</b>{l.score != null ? <span className={"sb " + band(l.score)} title={bandLabel(l.score)}>{l.score}</span> : <span className="sb">{"\u2014"}</span>}</div>
      <small>{l.url.replace(/^https?:\/\//, "")}{l.place ? " \u00b7 " + l.place : ""}</small>
      <div className="ocv">{l.events?.length ? l.events.slice(0, 2).map(e => e.v).join(" \u00b7 ") : (l.reasons?.[0] || "No details yet")}</div>
      <div className="ocs">{l.email ? <span title={l.email}>{"\u2709"} {l.email}</span> : <span className="none">No email</span>}</div></div>)}
      {!shown.length && <div className="empty" style={{ gridColumn: "1/-1" }}><Empty /><div>No leads in this stage{q ? " for this search" : ""}.</div></div>}</div>
    {shown.length > 120 && <p className="vs" style={{ marginTop: 10 }}>Showing the first 120 by score. Use search to narrow down.</p>}
    {open && <><div className="scrim" onClick={() => setOpen(null)} /><div className="drawer">
      <span className="chip">{STAGE_T[open.stage]}</span>
      <h2>{open.name}</h2><a href={open.url} target="_blank" rel="noreferrer">{open.url.replace(/^https?:\/\//, "")}</a>
      {open.score != null && <div className="fld"><small><span>Fit score</span><span>{bandLabel(open.score)}</span></small><div style={{ display: "flex", alignItems: "center", gap: 12 }}><span className={"sb " + band(open.score)} style={{ fontSize: 15 }}>{open.score}</span><div className="meter" style={{ flex: 1 }}><i style={{ width: open.score + "%", background: "var(--accent)" }} /></div></div>
        {open.reasons?.length > 0 && <div style={{ marginTop: 8 }}>{open.reasons.map(r => <div key={r} className="ldr">{"\u2713 " + r}</div>)}</div>}
        {open.missing?.length > 0 && <div style={{ marginTop: 4 }}>{open.missing.map(r => <div key={r} className="ldr miss">{"\u2717 " + r}</div>)}</div>}</div>}
      <div className="fld"><small><span>Contact</span></small><div>{open.email ? <a href={"mailto:" + open.email}>{open.email}</a> : <span className="none">No email on file</span>}</div><div>{open.phone || ""}</div><div>{open.address || ""}</div></div>
      {!!open.events?.length && <div className="fld"><small><span>Upcoming events</span></small>{open.events.map((e, i) => <div className="ev" key={i}><div>{e.v}</div><span>{e.date || ""}</span></div>)}</div>}
      {open.note && <div className="fld"><small><span>Outreach note</span></small><div>{open.note}</div></div>}
      <div style={{ margin: "14px 0", display: "flex", gap: 8, flexWrap: "wrap" }}>
        {open.stage === "qualified" && <button className="btn pri" disabled={busy} onClick={() => move(open, "contacted")}>Mark as contacted</button>}
        {open.stage === "contacted" && <button className="btn pri" disabled={busy} onClick={() => move(open, "replied")}>Mark as replied</button>}
        {open.stage === "new" && <span className="vs" style={{ margin: 0 }}>Add it to the scan list from Discover first.</span>}
        {open.stage === "scanning" && <span className="vs" style={{ margin: 0 }}>Waiting to be scanned. Run a scan from the top bar.</span>}
      </div>
      <p className="vs" style={{ marginTop: 18 }}>Personalised email drafts are the next step (Phase 3). Every email is reviewed by you before anything is sent.</p>
    </div></>}
  </div>);
}
const Empty = () => <svg width="120" height="80" viewBox="0 0 120 80" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="14" y="14" width="92" height="56" rx="8" strokeDasharray="3 4" /><path d="M14 30h92" /><circle cx="24" cy="22" r="2" fill="var(--accent)" stroke="none" /><path d="M30 46h30M30 55h50" strokeLinecap="round" /><path d="M84 42l8 8-8 8" stroke="var(--accent)" strokeLinecap="round" strokeLinejoin="round" /></svg>;
