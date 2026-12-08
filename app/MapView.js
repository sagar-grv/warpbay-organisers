"use client";
import { useEffect, useRef, useState } from "react";
export default function MapView({ rows, onOpen }) {
  const el = useRef(null); const map = useRef(null); const layer = useRef(null); const [geo, setGeo] = useState({}); const [left, setLeft] = useState(null); const L = useRef(null);
  const addrs = [...new Set(rows.map(r => r.address.v).filter(Boolean))];
  useEffect(() => { let dead = false; (async () => {
    const g = (await (await fetch("/api/geo")).json()).geo || {}; if (dead) return; setGeo(g);
    let todo = addrs.filter(a => !(a in g));
    while (todo.length && !dead) { setLeft(todo.length); const r = await (await fetch("/api/geo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ addresses: todo }) })).json().catch(() => ({})); if (!r.done) break; const g2 = (await (await fetch("/api/geo")).json()).geo || {}; if (dead) return; setGeo(g2); todo = addrs.filter(a => !(a in g2)); }
    setLeft(0);
  })(); return () => { dead = true; }; }, [addrs.length]);
  useEffect(() => { (async () => {
    if (!L.current) { L.current = (await import("leaflet")).default; await import("leaflet/dist/leaflet.css"); }
    const Lf = L.current; if (!map.current) { map.current = Lf.map(el.current).setView([22.5, 79], 5); Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "\u00a9 OpenStreetMap contributors" }).addTo(map.current); layer.current = Lf.layerGroup().addTo(map.current); }
    layer.current.clearLayers(); const pts = [];
    rows.forEach(r => { const g = geo[r.address.v]; if (!g || !g[0] || isNaN(g[0])) return; pts.push([g[0], g[1]]); const col = r.org === "Yes" ? "#1f9d63" : r.org === "Maybe" ? "#d99a1e" : "#8a8f98";
      const m = Lf.circleMarker([g[0], g[1]], { radius: 7, color: "#fff", weight: 2, fillColor: col, fillOpacity: g[2] === "area" ? 0.45 : 0.95 }).addTo(layer.current);
      { const tip = document.createElement("span"); tip.textContent = String(r.name || "") + (g[2] === "area" ? " (approximate area)" : ""); m.bindTooltip(tip); } m.on("click", () => onOpen(r)); });
    if (pts.length) map.current.fitBounds(pts, { padding: [30, 30], maxZoom: 9 });
  })(); }, [geo, rows]);
  useEffect(() => () => { map.current && map.current.remove(); map.current = null; }, []);
  const n = rows.filter(r => { const g = geo[r.address.v]; return g && g[0] && !isNaN(g[0]); }).length;
  return (<div><div style={{ margin: "0 0 10px", color: "var(--mute)", fontSize: 13 }}>{n} of {rows.filter(r => r.address.v).length} organisers with an address are on the map{left ? ` \u00b7 locating ${left} more (free OpenStreetMap, about 1 per second)\u2026` : ""}. Faded dots are approximate (area only, the exact address was not found). Green = Yes, amber = Maybe.</div>
    <div ref={el} id="wbmap" style={{ height: 560, borderRadius: 16, border: "1px solid var(--line)", overflow: "hidden" }} /></div>);
}
