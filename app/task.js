"use client";
import { useEffect, useState } from "react";
export const HOW = {
  scan: "Reads each website that has not been scanned yet: homepage plus contact, about and event pages. Pulls email, phone, address and upcoming events, checks them against the page text, then writes one row per site into the App Organisers tab. Your original sheet is never touched.",
  retry: "Tries the sites that failed before, one small batch at a time. Sites that are down or block robots will fail again, the reason is shown in the Scans list.",
  rescan: "Runs the AI pass again on sites where it was missing or rate-limited. Only the AI fields are updated.",
  browser: "Opens hard sites in a real headless browser, for pages that only show contact details after scripts run. Slower than a normal scan.",
  refresh: "Re-reads sites older than your refresh setting (daily, weekly, monthly) and records what changed between scans.",
  fill: "Follows linked contact, about and event pages (and PDFs, images, YouTube if ticked) for organisers with empty fields. Only empty fields are filled, nothing is overwritten.",
  autopilot: "Same as fill gaps, with the options you ticked. Runs in small batches while this page is open. A daily background run also happens on its own.",
  discover: "Asks an AI web search for organisers in your topic, checks each site is reachable and allows reading, and lists them as suggestions. Nothing is added until you press Add.",
  import: "Reads your CSV, picks the website column, and stores new sites in the App Imports tab. They join the next scan. Duplicates are skipped.",
  export: "Builds a file in your browser from the rows currently shown. Nothing is sent anywhere."
};
export const emit = (id, title, state, line) => { try { window.dispatchEvent(new CustomEvent("wb-task", { detail: { id, title, state, line, at: Date.now() } })); } catch {} };
export function TaskPanel() {
  const [t, setT] = useState({}); const [open, setOpen] = useState({});
  useEffect(() => { const h = e => { const d = e.detail; setT(s => ({ ...s, [d.id]: { ...(s[d.id] || {}), ...d, log: [...((s[d.id]?.log) || []).slice(-4), ...(d.line && d.line !== s[d.id]?.line ? [d.line] : [])] } })); }; window.addEventListener("wb-task", h); return () => window.removeEventListener("wb-task", h); }, []);
  const ids = Object.keys(t); if (!ids.length) return null;
  return <div className="taskp" aria-live="polite">{ids.map(id => { const x = t[id]; return <div className={"taskc " + x.state} key={id}><div className="th"><i className="dot" /><b>{x.title}</b><span>{x.state === "running" ? "Running" : x.state === "error" ? "Stopped" : "Done"}</span><button onClick={() => setT(s => Object.fromEntries(Object.entries(s).filter(([k]) => k !== id)))} aria-label="Dismiss">{"\u00d7"}</button></div>
    {x.state === "running" && <div className="meter"><i className="ind" /></div>}
    <div className="tl">{x.line}</div>
    <button className="tw" onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))}>{open[id] ? "Hide how it works" : "How this works"}</button>
    {open[id] && <p className="tx">{HOW[id]}</p>}</div>; })}</div>;
}
