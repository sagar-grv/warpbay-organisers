"use client";
import { useEffect, useState } from "react";
export default function LoginForm({ googleEnabled, passwordEnabled }) {
  const [code, setCode] = useState(""); useEffect(() => { setCode(new URLSearchParams(location.search).get("e") || ""); }, []);
  const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    if (r.ok) location.href = "/"; else { const j = await r.json().catch(() => ({})); setErr(j.error || "That password is not right."); setBusy(false); }
  };
  return (<main className="login"><form onSubmit={go}>
    <svg width="34" height="34" viewBox="0 0 26 26" fill="none"><rect x="1" y="1" width="24" height="24" rx="7" stroke="currentColor" strokeWidth="1.6" /><path d="M6 17l4-8 3 5 2-3 5 6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><circle cx="19" cy="8" r="1.6" fill="var(--accent)" /></svg>
    <h1>WarpBay Organisers</h1><p>{googleEnabled ? "Private workspace. Sign in with an allowed Google account." : passwordEnabled ? "Private workspace. Sign in with the admin password." : "Sign-in is not configured on this deployment."}</p>
    {googleEnabled && <a className="btn pri" href="/api/auth/google" id="gbtn" style={{ textAlign: "center", textDecoration: "none" }}>Continue with Google</a>}
    {code && <div className="err" id="autherr">{{ denied: "That Google account is not on the allowed list. Ask an admin to add it.", notconfigured: "Google sign-in is not set up yet. Use the admin password.", state: "Sign-in expired. Try again.", exchange: "Google sign-in failed. Try again.", token: "Google sign-in failed. Try again." }[code] || "Sign-in failed."}</div>}
    {passwordEnabled && <><p style={{ marginTop: 18, fontSize: 12 }}>Admin password (emergency only)</p>
    <input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} />
    <button className="btn pri" disabled={busy || !pw}>{busy ? "Checking..." : "Open"}</button></>}
    {err && <div className="err">{err}</div>}
  </form></main>);
}
