"use client";
import { useEffect, useState } from "react";
import { emit } from "./task";
const FLD = [["name", "Name"], ["email", "Email"], ["phone", "Phone"], ["address", "Address"], ["org", "Fit"]];
const val = (m, f) => f === "name" || f === "org" ? m[f] || "" : m[f]?.v || "";
const dom = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
// Default pick per field: the kept organiser's value, or when it is empty the most confident non-empty one. Empty beats wrong, so nothing is guessed.
const defaults = (g, keep) => { const p = {}; const K = g.members.find(m => m.inputUrl === keep); for (const [f] of FLD) { let s = K; if (!val(K, f)) { const c = g.members.filter(m => val(m, f)).sort((a, b) => (b[f]?.c || 0) - (a[f]?.c || 0))[0]; if (c) s = c; } p[f] = s.inputUrl; } return p; };
function Group({ g, onDone }) {
  const [keep, setKeep] = useState(g.members[0].inputUrl); const [picks, setPicks] = useState(() => defaults(g, g.members[0].inputUrl)); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const K = g.members.find(m => m.inputUrl === keep); const others = g.members.filter(m => m.inputUrl !== keep);
  const pickKeep = u => { setKeep(u); setPicks(defaults(g, u)); };
  const merge = async () => {
    if (!window.confirm(`Merge ${others.length} into "${K.name || dom(K.url || K.inputUrl)}"? The extra ${others.length === 1 ? "row is" : "rows are"} removed from the app. Your original sheet tabs are not changed, and you can undo this.`)) return;
    setBusy(true); setErr(""); emit("dupes", "Merge duplicates", "running", "Merging and saving the chosen values\u2026");
    try { const r = await (await fetch("/api/dupes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "merge", keep, remove: others.map(m => m.inputUrl), picks }) })).json(); if (r.error) { setErr(r.error); emit("dupes", "Merge duplicates", "error", r.error); } else { emit("dupes", "Merge duplicates", "done", `Merged ${r.merged} into one. Undo is below.`); onDone(); } } catch { setErr("Merge failed. Nothing was changed."); emit("dupes", "Merge duplicates", "error", "Merge failed. Nothing was changed."); } finally { setBusy(false); }
  };
  const apart = async () => { setBusy(true); await fetch("/api/dupes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "separate", urls: g.members.map(m => m.inputUrl) }) }); setBusy(false); onDone(); };
  const diff = f => new Set(g.members.map(m => val(m, f).toLowerCase().trim())).size > 1;
  return (<div className="card dupc" style={{ marginBottom: 16, overflowX: "auto" }}>
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}><b>{g.members.length} possible duplicates</b>{g.reasons.map(r => <span className="chip" key={r}>{r}</span>)}<span className="sp" /><button className="btn" disabled={busy} onClick={apart}>Not duplicates</button><button className="btn pri" disabled={busy} onClick={merge}>Merge and delete extras</button></div>
    <table className="dupt" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}><thead><tr><th /><>{g.members.map(m => <th key={m.inputUrl} style={{ textAlign: "left", verticalAlign: "top", padding: "6px 10px", borderBottom: "1px solid var(--line)", minWidth: 200 }}><label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}><input type="radio" name={"keep" + g.id} checked={keep === m.inputUrl} onChange={() => pickKeep(m.inputUrl)} /><span>{keep === m.inputUrl ? "Keep this one" : "Merge into kept"}</span></label><div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--mute)", wordBreak: "break-all", marginTop: 4 }}><a href={m.url || m.inputUrl} target="_blank" rel="noreferrer">{m.inputUrl.replace(/^https?:\/\//, "")}</a></div></th>)}</></tr></thead>
      <tbody>{FLD.map(([f, t]) => <tr key={f}><td style={{ padding: "8px 10px 8px 0", color: "var(--mute)", whiteSpace: "nowrap", verticalAlign: "top" }}>{t}{diff(f) && <span className="dup" style={{ marginLeft: 6 }}>differs</span>}</td>{g.members.map(m => { const v = val(m, f); const on = picks[f] === m.inputUrl; return <td key={m.inputUrl} style={{ padding: "8px 10px", verticalAlign: "top", borderBottom: "1px solid var(--soft)", wordBreak: "break-word" }}>{v ? <label style={{ display: "flex", gap: 6, alignItems: "flex-start", cursor: "pointer" }}><input type="radio" name={f + g.id} checked={on} onChange={() => setPicks(p => ({ ...p, [f]: m.inputUrl }))} style={{ marginTop: 3 }} /><span>{v}{f !== "name" && f !== "org" && m[f]?.c ? <small style={{ color: "var(--mute)" }}> · {m[f].c}%</small> : null}</span></label> : <span style={{ color: "var(--mute)" }}>empty</span>}</td>; })}</tr>)}
        <tr><td style={{ padding: "8px 10px 8px 0", color: "var(--mute)", verticalAlign: "top" }}>Events</td>{g.members.map(m => <td key={m.inputUrl} style={{ padding: "8px 10px", verticalAlign: "top" }}>{m.events} found{m.evNames.length ? <div style={{ fontSize: 12, color: "var(--mute)" }}>{m.evNames.join(", ")}</div> : null}</td>)}</tr>
        <tr><td style={{ padding: "8px 10px 8px 0", color: "var(--mute)" }}>Score</td>{g.members.map(m => <td key={m.inputUrl} style={{ padding: "8px 10px" }}>{m.overall || "-"}{m.status !== "ok" ? " · " + m.status : ""}</td>)}</tr>
      </tbody></table>
    <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--mute)" }}>Events from all rows are combined. Notes, lists and Saved stars move to the kept one. A field you leave empty stays empty, nothing is guessed.</p>
    {err && <p className="err">{err}</p>}</div>);
}
export default function Duplicates({ onChanged }) {
  const [d, setD] = useState(null); const [err, setErr] = useState("");
  const load = () => fetch("/api/dupes").then(r => r.json()).then(j => { if (j.error) setErr(j.error); else setD(j); }).catch(() => setErr("Could not load duplicates."));
  useEffect(() => { load(); }, []);
  const changed = () => { load(); onChanged && onChanged(); };
  const undo = async at => { emit("dupes", "Merge duplicates", "running", "Undoing the merge\u2026"); const r = await (await fetch("/api/dupes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "undo", at }) })).json(); emit("dupes", "Merge duplicates", r.error ? "error" : "done", r.error || "Merge undone. The rows are back."); changed(); };
  const reset = async () => { await fetch("/api/dupes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "unseparate" }) }); changed(); };
  return (<div><h1 className="vt">Duplicates</h1><p className="vs">Organisers that look like the same company, side by side. Pick what to keep, then merge. The extra rows are removed from the app, your original sheet tabs are never changed.</p>
    {err && <p className="err">{err}</p>}{!d && !err && <p className="vs">Looking for duplicates\u2026</p>}
    {d && <div id="dupl" style={{ maxWidth: 1000 }}>
      <p style={{ margin: "0 0 14px" }}><b>{d.groups.length}</b> {d.groups.length === 1 ? "group" : "groups"} to review.{d.separate ? <> <button className="btn" style={{ marginLeft: 8 }} onClick={reset}>Show {d.separate} hidden "not duplicates" again</button></> : null}</p>
      {d.groups.map(g => <Group key={g.id + g.members.length} g={g} onDone={changed} />)}
      {!d.groups.length && <div className="card"><p style={{ margin: 0 }}>No duplicates found.</p></div>}
      {d.merged.length > 0 && <div className="card" style={{ marginTop: 18 }}><h3>Recently merged</h3>{d.merged.map(x => <div className="ev" key={x.at}><div>{x.removed.map(r => r.name || r.url.replace(/^https?:\/\//, "")).join(", ")} merged into {x.keepName}<div style={{ fontSize: 12, color: "var(--mute)" }}>{new Date(x.at).toLocaleString()}</div></div><span><button className="btn" onClick={() => undo(x.at)}>Undo</button></span></div>)}</div>}
    </div>}</div>);
}
