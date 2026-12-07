"use client";
import { useEffect, useState } from "react";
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
    </div></div>);
}
