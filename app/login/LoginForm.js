"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
export default function LoginForm({ googleEnabled, passwordEnabled }) {
  const router=useRouter();
  const [code, setCode] = useState(""); useEffect(() => { setCode(new URLSearchParams(location.search).get("e") || ""); }, []);
  const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    if (r.ok) {router.replace("/");router.refresh();} else { const j = await r.json().catch(() => ({})); setErr(j.error || "That password is not right."); setBusy(false); }
  };
  return (<main className="login"><section className="login-intro" aria-label="About WarpBay"><div className="workspace-brand"><span className="workspace-wordmark" role="img" aria-label="WarpBay"/><span className="workspace-product">LEAD INTELLIGENCE</span></div><div className="login-editorial"><div className="login-kicker">PRIVATE RESEARCH WORKSPACE</div><h2>Evidence before outreach.</h2><p>Identify event organisers, understand the source behind each lead, and keep your research in one place.</p><ol className="login-process"><li><span>01</span><div><b>Screen</b><small>Import and analyse website batches</small></div></li><li><span>02</span><div><b>Qualify</b><small>Review sources and organiser ownership</small></div></li><li><span>03</span><div><b>Activate</b><small>Export clean, consolidated company records</small></div></li></ol></div><div className="login-footnote">WarpBay · Event data intelligence</div></section><div className="login-entry"><form onSubmit={go}>
    <div className="login-access-mark" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg></div>
    <span className="login-label">SECURE WORKSPACE</span><h1>Welcome to WarpBay</h1><p>{googleEnabled ? "Private workspace. Sign in with an allowed Google account." : passwordEnabled ? "Private workspace. Sign in with the admin password." : "Sign-in is not configured on this deployment."}</p>
    {googleEnabled && <a className="btn pri" href="/api/auth/google" id="gbtn" style={{ textAlign: "center", textDecoration: "none" }}>Continue with Google</a>}
    {code && <div role="alert" className="err" id="autherr">{{ denied: "That Google account is not on the allowed list. Ask an admin to add it.", notconfigured: "Google sign-in is not set up yet. Use the admin password.", state: "Sign-in expired. Try again.", exchange: "Google sign-in failed. Try again.", token: "Google sign-in failed. Try again." }[code] || "Sign-in failed."}</div>}
    {passwordEnabled && <><p style={{ marginTop: 18, fontSize: 12 }}>Admin password (emergency only)</p>
    <input type="password" autoFocus autoComplete="current-password" aria-label="Admin password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} />
    <button className="btn pri" disabled={busy || !pw}>{busy ? "Signing in…" : "Sign in"}</button></>}
    {err && <div role="alert" className="err">{err}</div>}
  </form></div></main>);
}
