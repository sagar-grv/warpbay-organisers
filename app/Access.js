"use client";
import { useEffect, useState } from "react";
const ACT_CLR = { create: "#157347", update: "#1d4ed8", delete: "#b42318", restore: "#7c3aed", "sign-in": "#475467", "sign-out": "#475467", "sign-in denied": "#b42318", export: "#92400e", run: "#475467", ask: "#475467" };
function Activity() {
  const [d, setD] = useState(null); const [u, setU] = useState(""); const [ac, setAc] = useState(""); const [ar, setAr] = useState(""); const [q, setQ] = useState(""); const [win, setWin] = useState("7"); const [lim, setLim] = useState(100); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = async () => { setBusy(true); setErr(""); try { const r = await fetch("/api/activity"); if (!r.ok) throw new Error(); setD(await r.json()); } catch { setErr("Could not load the activity log. "); } setBusy(false); };
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, []);
  const items = d?.items || []; const uniq = k => [...new Set(items.map(x => x[k]).filter(Boolean))].sort();
  const cut = win === "all" ? 0 : Date.now() - +win * 864e5; const qq = q.toLowerCase();
  const f = items.filter(x => (!u || x.user === u) && (!ac || x.action === ac) && (!ar || x.area === ar) && (!cut || Date.parse(x.at) >= cut) && (!qq || (x.target + " " + x.detail + " " + x.user).toLowerCase().includes(qq)));
  const fx = v => { v = String(v ?? ""); return /^[=+\-@\t]/.test(v) ? "'" + v : v; };
  const csv = () => { const e = v => '"' + fx(v).replace(/"/g, '""') + '"'; const t = [["time", "user", "role", "action", "area", "target", "detail"].join(","), ...f.map(x => [x.at, x.user, x.role, x.action, x.area, x.target, x.detail].map(e).join(","))].join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: "text/csv" })); a.download = "warpbay-activity.csv"; a.click(); };
  const when = s => { const t = new Date(s); return isNaN(t) ? s : t.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }); };
  if (!d) return <div className="card actc"><h3>Activity log</h3><p className="vs">{err || "Loading..."}{err && <button className="btn" onClick={load} disabled={busy}>Retry</button>}</p></div>;
  if (d.error) return null;
  return (<div className="card actc" id="activity"><div className="acth"><div><h3 style={{ margin: 0 }}>Activity log</h3><p className="vs" style={{ margin: "4px 0 0" }}>Who did what in the app, on which data. Stored in the App Activity tab of the sheet. {d.total} events in total. Page views and searches are not logged.</p></div><span className="acta"><button className="btn" onClick={load} disabled={busy}>{busy ? "Refreshing..." : "Refresh"}</button><button className="btn" id="actcsv" onClick={csv}>Download CSV</button></span></div>
    <div className="actf"><select className="inp" id="actuser" value={u} onChange={e => { setU(e.target.value); setLim(100); }}><option value="">All users</option>{uniq("user").map(x => <option key={x}>{x}</option>)}</select>
      <select className="inp" id="actact" value={ac} onChange={e => { setAc(e.target.value); setLim(100); }}><option value="">All actions</option>{uniq("action").map(x => <option key={x}>{x}</option>)}</select>
      <select className="inp" value={ar} onChange={e => { setAr(e.target.value); setLim(100); }}><option value="">All areas</option>{uniq("area").map(x => <option key={x}>{x}</option>)}</select>
      <select className="inp" value={win} onChange={e => { setWin(e.target.value); setLim(100); }}><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option></select>
      <input className="inp" id="actq" placeholder="Search names, details" value={q} onChange={e => { setQ(e.target.value); setLim(100); }} /></div>
    <div className="actn">{f.length} shown</div>
    <div className="actl">{f.slice(0, lim).map((x, i) => <div className="actr" key={x.at + i}><span className="actt">{when(x.at)}</span><span className="actu" title={x.role}>{x.user}</span><span className="actb" style={{ color: ACT_CLR[x.action] || "var(--ink)", borderColor: ACT_CLR[x.action] || "var(--line)" }}>{x.action}</span><span className="actw"><b>{x.area}</b>{x.target ? ": " + x.target : ""}<small>{x.detail}</small></span></div>)}{!f.length && <p className="vs" style={{ padding: 12 }}>Nothing logged for this filter yet.</p>}</div>
    {f.length > lim && <button className="btn" style={{ marginTop: 10 }} onClick={() => setLim(l => l + 200)}>Show more</button>}</div>);
}
export default function Access() {
  const [d, setD] = useState(null); const [email, setEmail] = useState(""); const [msg, setMsg] = useState("");
  const load = () => fetch("/api/users").then(r => r.json()).then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  const act = async (e, action) => { setMsg(""); const r = await (await fetch("/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: e, action }) })).json(); if (r.error) setMsg(r.error); else { setEmail(""); setMsg(action === "add" ? "Added to the app list. While the Google project is in Testing, also add this address under Google Auth Platform > Audience > Test users." : "Removed. Their current session ends within 12 hours."); } load(); };
  if (!d) return <div><h1 className="vt">Access</h1></div>;
  if (d.error) return <div><h1 className="vt">Access</h1><p className="vs">Only admins can manage who can sign in.</p></div>;
  return (<div><h1 className="vt">Access</h1><p className="vs">Who can sign in to WarpBay with Google. Anyone not on this list is turned away.</p>
    <div className="card" style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", gap: 10 }}><input id="newuser" className="inp" style={{ flex: 1 }} placeholder="name@gmail.com" value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && email && act(email, "add")} /><button className="btn pri" disabled={!email.trim()} onClick={() => act(email, "add")}>Add person</button></div>
      {msg && <p id="usermsg" style={{ margin: "12px 0 0" }}>{msg}</p>}
      <div style={{ marginTop: 16 }}>{d.admins.map(a => <div className="ev" key={a}><div>{a}</div><span>admin</span></div>)}{d.users.filter(u => !d.admins.includes(u)).map(u => <div className="ev" key={u}><div>{u}</div><span><button className="btn" onClick={() => act(u, "remove")}>Remove</button></span></div>)}</div>
    </div>
    <Activity /></div>);
}
