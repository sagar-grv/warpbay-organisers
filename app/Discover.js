"use client";
import { useEffect, useState } from "react";
import { emit } from "./task";
export default function Discover({ onAdded }) {
  const [topic, setTopic] = useState(""); const [items, setItems] = useState([]); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (busy) emit("discover", "Discover", "running", "Searching the web for \u201c" + topic + "\u201d and checking each site\u2026"); else if (msg) emit("discover", "Discover", /^Found/.test(msg) ? "done" : "error", msg); }, [busy, msg]);
  const load = () => fetch("/api/discover").then(r => r.json()).then(j => setItems(j.items || [])).catch(() => {});
  useEffect(() => { load(); }, []);
  const find = async () => { setBusy(true); setMsg(""); try { const r = await (await fetch("/api/discover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic }) })).json(); setMsg(r.error || `Found ${r.found} suggestions. ${r.added} new organisers added below, ${r.known} already known, ${r.unreachable} skipped (site unreachable or blocks robots).`); await load(); } catch { setMsg("Search failed. Try again."); } finally { setBusy(false); } };
  const act = async (u, action) => { await fetch("/api/discover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: u, action }) }); if (action === "add") onAdded && onAdded(); load(); };
  const cand = items.filter(x => x.status === "candidate");
  return (<div><h1 className="vt">Discover</h1><p className="vs">Find organisers that are not in your list yet. Suggestions come from an AI web search, are checked to be reachable and to allow reading, and are only suggestions. Nothing is scanned until you add it.</p>
    <div className="card" style={{ maxWidth: 820 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><input id="dtopic" className="inp" style={{ flex: 1, minWidth: 240 }} placeholder="Industry or topic, for example packaging, solar energy, healthcare" value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === "Enter" && topic && !busy && find()} /><button className="btn pri" disabled={busy || !topic.trim()} onClick={find}>{busy ? "Searching\u2026" : "Find organisers"}</button></div>
      {msg && <p id="dmsg" style={{ margin: "12px 0 0" }}>{msg}</p>}
    </div>
    <div style={{ maxWidth: 820, marginTop: 18 }}>{cand.map(x => <div className="card" key={x.url} style={{ marginBottom: 10, display: "flex", gap: 12, alignItems: "center" }}><div style={{ flex: 1, minWidth: 0 }}><b>{x.name}</b><div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--mute)" }}><a href={x.url} target="_blank" rel="noreferrer">{x.url.replace(/^https?:\/\//, "")}</a> · topic: {x.topic}</div></div><button className="btn pri" onClick={() => act(x.url, "add")}>Add to scan list</button><button className="btn" onClick={() => act(x.url, "dismiss")}>Dismiss</button></div>)}{!cand.length && <p className="vs">No open suggestions.</p>}</div></div>);
}
