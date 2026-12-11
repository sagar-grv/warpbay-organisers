"use client";
import { useEffect, useState } from "react";

// Trash: everything the app has removed, grouped by the batch it went out in, with the action
// that took it (Removed = deleted, Merged = folded into another organiser). Restore is per entry
// and per batch, and it puts the row back exactly as it was because the delete is only a marker.
const when = at => new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function Trash({ onRestored }) {
  const [data, setData] = useState({ batches: [], items: [], counts: { removed: 0, merged: 0 } });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const r = await fetch("/api/hide?items=1", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Could not load the trash.");
      setData({ batches: j.batches || [], items: j.items || [], counts: j.counts || { removed: 0, merged: 0 } });
      setErr("");
    } catch (e) { setErr(String(e.message || e)); }
  };
  useEffect(() => { load(); }, []);

  const post = async body => {
    const r = await fetch("/api/hide", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Could not restore.");
    return j;
  };

  const restoreOne = async url => {
    setBusy(url); setMsg("");
    try { const j = await post({ action: "restore", url }); setMsg("Restored 1 organiser."); await load(); onRestored?.(); return j; }
    catch (e) { setMsg(String(e.message || e)); }
    finally { setBusy(""); }
  };
  const restoreBatch = async at => {
    setBusy(at); setMsg("");
    try { const j = await post({ action: "undo", at }); setMsg(`Restored ${j.restored ?? 0} organisers.`); await load(); onRestored?.(); }
    catch (e) { setMsg(String(e.message || e)); }
    finally { setBusy(""); }
  };

  const items = data.items.filter(it => !q || (it.name + " " + it.url).toLowerCase().includes(q.toLowerCase()));
  const byBatch = new Map();
  for (const it of items) { if (!byBatch.has(it.at)) byBatch.set(it.at, []); byBatch.get(it.at).push(it); }
  const batches = [...byBatch.entries()].sort((a, z) => String(z[0]).localeCompare(String(a[0])));

  return (
    <div>
      <h1 className="h1">Trash</h1>
      <p className="sub">Everything the app has taken out of the list, newest first. Nothing here is deleted for real: restoring puts the organiser back exactly as it was, with its contacts, score and events.</p>
      <div style={{ display: "flex", gap: 28, margin: "18px 0 10px" }}>
        {[[data.counts.removed ?? 0, "removed"], [data.counts.merged ?? 0, "merged"], [batches.length, "batches"]].map(([n, l]) => (
          <div key={l}><div style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.1 }}>{n}</div><div className="sub" style={{ margin: 0, fontSize: 13 }}>{l}</div></div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", margin: "10px 0 4px" }}>
        <input className="inp" style={{ maxWidth: 360 }} placeholder="Search the trash by name or address" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn" onClick={load} disabled={!!busy}>Refresh</button>
      </div>
      {msg && <p className="sub" role="status">{msg}</p>}
      {err && <p className="sub" style={{ color: "#b42318" }}>{err}</p>}
      {!batches.length && !err && <div className="empty">Nothing in the trash.</div>}
      {batches.map(([at, list]) => {
        const merged = list.some(i => i.action === "merged");
        return (
          <section key={at} style={{ marginTop: 18 }}>
            <div className="bhead" style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
              <b>{list.length} {merged ? "merged" : "removed"}</b>
              <span className="sub" style={{ margin: 0 }}>{when(at)}</span>
              <span style={{ fontSize: 12, padding: "3px 9px", borderRadius: 999, background: merged ? "#e3e6f4" : "#f4f2ee", color: "#17181b" }}>{merged ? "Merged" : "Removed"}</span>
              <button className="btn" onClick={() => restoreBatch(at)} disabled={!!busy}>
                {busy === at ? "Restoring…" : `Restore all ${list.length}`}
              </button>
            </div>
            <div style={{ overflowX: "auto", border: "1px solid var(--line, #e6e3dd)", borderRadius: 12, marginTop: 10 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, tableLayout: "fixed" }}>
                <thead><tr><th style={{ textAlign: "left", padding: "10px 12px", width: "44%" }}>Organiser</th><th style={{ textAlign: "left", padding: "10px 12px", width: "34%" }}>Address</th><th style={{ textAlign: "left", padding: "10px 12px", width: "13%" }}>Action</th><th style={{ padding: "10px 12px", width: 120 }} /></tr></thead>
                <tbody>
                  {list.map(it => (
                    <tr key={it.url}>
                      <td style={{ padding: "10px 12px", borderTop: "1px solid #eeece7", overflowWrap: "anywhere" }}>{it.name || it.url}</td>
                      <td style={{ padding: "10px 12px", borderTop: "1px solid #eeece7", color: "#6b6f76", overflowWrap: "anywhere" }}>{it.url}</td>
                      <td style={{ padding: "10px 12px", borderTop: "1px solid #eeece7", overflowWrap: "anywhere" }}>{it.action === "merged" ? `Merged into ${it.into || "another row"}` : "Removed"}</td>
                      <td style={{ padding: "10px 12px", borderTop: "1px solid #eeece7", textAlign: "right" }}>
                        <button className="btn" onClick={() => restoreOne(it.url)} disabled={!!busy}>
                          {busy === it.url ? "Restoring…" : "Restore"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
