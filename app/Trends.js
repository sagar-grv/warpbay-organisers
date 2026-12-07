"use client";
import { useMemo, useState } from "react";
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// Start date of an event date text such as "Dec 14 - 15, 2026", "14 Dec 2026" or "Dec 2026". Returns null when it cannot be read, never a guess.
export function parseStart(t) {
  let s = String(t || ""); if (!s) return null; let m;
  s = s.replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/(\d)([A-Za-z])/g, "$1 $2").replace(/([A-Za-z])(\d)/g, "$1 $2");
  if ((m = s.match(/\b(20\d\d)-(\d{2})-(\d{2})\b/)) && +m[2] >= 1 && +m[2] <= 12) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d\d)\b/)) && +m[2] >= 1 && +m[2] <= 12) return new Date(+m[3], +m[2] - 1, +m[1]);
  const ys = s.match(/\b(20\d\d)\b/g); if (!ys) return null; const year = +ys[ys.length - 1];
  const re = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i; const mm = s.match(re); if (!mm) return null; const mo = MON[mm[1].toLowerCase()]; const i = mm.index;
  const pre = s.slice(0, i); const post = s.slice(i + mm[0].length); let day = 1; let d;
  if ((d = pre.match(/(\d{1,2})(?:\s*[-–,]\s*\d{1,2})*\s*$/))) day = +d[1]; else if ((d = post.match(/^\s*(\d{1,2})\b(?!\s*\d)/)) && +d[1] <= 31) day = +d[1];
  return day >= 1 && day <= 31 ? new Date(year, mo, day) : null;
}
const pct = (n, d) => d ? Math.round(n / d * 100) : 0;
const C = { Yes: "var(--hi)", Maybe: "var(--mid)", No: "var(--lo)" };
function Area({ data, onPick }) {
  const W = 760, H = 220, P = { l: 30, r: 10, t: 14, b: 34 }; const mx = Math.max(1, ...data.map(d => d[1])); const n = data.length;
  if (!n) return <div className="none">No dated events</div>;
  const x = i => P.l + (n === 1 ? (W - P.l - P.r) / 2 : i * (W - P.l - P.r) / (n - 1)); const y = v => P.t + (H - P.t - P.b) * (1 - v / mx);
  const pts = data.map((d, i) => [x(i), y(d[1])]); const line = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Upcoming events over time">
    {[0, .5, 1].map(f => <g key={f}><line x1={P.l} x2={W - P.r} y1={y(mx * f)} y2={y(mx * f)} stroke="var(--soft)" /><text x={P.l - 6} y={y(mx * f) + 4} textAnchor="end" fontSize="10" fill="var(--mute)">{Math.round(mx * f)}</text></g>)}
    <path d={line + ` L${pts[n - 1][0]} ${H - P.b} L${pts[0][0]} ${H - P.b} Z`} fill="var(--accent)" opacity=".12" /><path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
    {data.map((d, i) => <g key={d[0]}><circle cx={pts[i][0]} cy={pts[i][1]} r="3.5" fill="var(--accent)"><title>{d[0] + ": " + d[1] + " events"}</title></circle>{(n <= 14 || i % Math.ceil(n / 12) === 0) && <text x={pts[i][0]} y={H - 14} textAnchor="middle" fontSize="10" fill="var(--mute)">{d[0]}</text>}{(n <= 14 || d[1] === mx) && <text x={pts[i][0]} y={pts[i][1] - 8} textAnchor="middle" fontSize="10" fill="var(--ink)">{d[1]}</text>}</g>)}
  </svg>;
}
function Donut({ data, onPick }) {
  const tot = data.reduce((a, d) => a + d[1], 0) || 1; const r = 54, L = 2 * Math.PI * r; let off = 0;
  return <div style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}><svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Organiser fit mix"><circle cx="70" cy="70" r={r} fill="none" stroke="var(--soft)" strokeWidth="18" />{data.map(([k, v]) => { const len = L * v / tot; const e = <circle key={k} cx="70" cy="70" r={r} fill="none" stroke={C[k] || "var(--mute)"} strokeWidth="18" strokeDasharray={`${len} ${L - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)"><title>{k + ": " + v}</title></circle>; off += len; return e; })}<text x="70" y="68" textAnchor="middle" fontSize="22" fill="var(--ink)">{tot === 1 && !data.some(d => d[1]) ? 0 : tot}</text><text x="70" y="86" textAnchor="middle" fontSize="10" fill="var(--mute)">organisers</text></svg>
    <div>{data.map(([k, v]) => <button key={k} className="tl-row" onClick={() => onPick(k)}><i style={{ background: C[k] }} />{k}<b>{v}</b><span>{pct(v, tot)}%</span></button>)}</div></div>;
}
function HBars({ data, onPick, unit = "" }) {
  const mx = Math.max(1, ...data.map(d => d[1])); if (!data.length) return <div className="none">No data</div>;
  return <div className="hb">{data.map(([k, v, f]) => <button key={k} className="hbr" onClick={() => onPick && onPick(k)} disabled={!onPick}><span className="hk">{k}</span><span className="ht"><i style={{ width: Math.max(2, v / mx * 100) + "%" }} /></span><b>{v}{unit}</b></button>)}</div>;
}
function Cols({ data, color }) { const mx = Math.max(1, ...data.map(d => d[1])); return <div className="bars">{data.map(([k, v]) => <div key={k} className="barc"><span className="bv">{v}</span><i style={{ height: Math.max(3, v / mx * 120), background: color }} /><span className="bk">{k}</span></div>)}</div>; }
const Card = ({ t, sub, wide, children }) => <div className={"card" + (wide ? " wide" : "")}><h3>{t}{sub && <small className="tsub">{sub}</small>}</h3>{children}</div>;
export default function Trends({ rows, go, open }) {
  const [fit, setFit] = useState(""); const [cat, setCat] = useState(""); const [country, setCountry] = useState(""); const [grain, setGrain] = useState("month");
  const all = rows; const cats = useMemo(() => [...new Set(all.map(r => r.cat).filter(Boolean))], [all]); const countries = useMemo(() => [...new Set(all.map(r => r.loc?.country).filter(Boolean))].sort(), [all]);
  const rs = useMemo(() => all.filter(r => (!fit || r.org === fit) && (!cat || r.cat === cat) && (!country || r.loc?.country === country)), [all, fit, cat, country]);
  const A = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0); const mon = {}, fitc = { Yes: 0, Maybe: 0, No: 0 }, catc = {}, cty = {}, cit = {}, ty = {}, sc = Array.from({ length: 10 }, (_, i) => [i * 10 + "", 0]);
    let ev = 0, evDated = 0, evUp = 0, em = 0, ph = 0, ad = 0, evr = 0, full = 0, sum = 0, w7 = 0; const fresh = { "Last 24 hours": 0, "2 to 7 days": 0, "8 to 30 days": 0, "Older": 0 }; const up = [];
    rs.forEach(r => {
      fitc[r.org] = (fitc[r.org] || 0) + 1; if (r.cat) catc[r.cat] = (catc[r.cat] || 0) + 1; if (r.loc?.country) cty[r.loc.country] = (cty[r.loc.country] || 0) + 1; if (r.loc?.city) cit[r.loc.city] = (cit[r.loc.city] || 0) + 1; if (r.type) ty[r.type] = (ty[r.type] || 0) + 1;
      sc[Math.min(9, Math.floor((r.overall || 0) / 10))][1]++; sum += r.overall || 0;
      const e = r.email?.v, p = r.phone?.v, a = r.address?.v, n = (r.events?.list || []).length; if (e) em++; if (p) ph++; if (a) ad++; if (n) evr++; if (e && p && a && n) full++;
      const age = r.scannedAt ? (Date.now() - new Date(r.scannedAt)) / 864e5 : 1e9; fresh[age <= 1 ? "Last 24 hours" : age <= 7 ? "2 to 7 days" : age <= 30 ? "8 to 30 days" : "Older"]++; if (age <= 7) w7++;
      (r.events?.list || []).forEach(x => { ev++; const d = parseStart(x.date); if (d && !isNaN(d)) { evDated++; if (d >= today) { evUp++; up.push({ d, name: x.v, venue: x.venue, org: r }); const k = grain === "quarter" ? d.getFullYear() + " Q" + (Math.floor(d.getMonth() / 3) + 1) : d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); mon[k] = (mon[k] || 0) + 1; } } });
    });
    const ent = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
    return { n: rs.length, ev, evDated, evUp, em, ph, ad, evr, full, avg: rs.length ? Math.round(sum / rs.length) : 0, w7, fresh: Object.entries(fresh), fit: Object.entries(fitc), cat: ent(catc), cty: ent(cty).slice(0, 8), cit: ent(cit).slice(0, 8), ty: ent(ty), sc, mon: Object.entries(mon).sort((a, b) => a[0].localeCompare(b[0])).slice(0, 36), top: [...rs].sort((a, b) => (b.overall || 0) - (a.overall || 0)).slice(0, 10), up: up.sort((a, b) => a.d - b.d).slice(0, 8) };
  }, [rs, grain]);
  const K = ({ v, l, s }) => <div className="kpi"><b>{v}</b><span>{l}</span>{s && <small>{s}</small>}</div>;
  const fmt = d => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return (<div id="trendsp"><h1 className="vt">Trends</h1><p className="vs">Live numbers from your scanned organisers. Filters apply to every chart. Click a bar, slice or row to open the matching organisers in Research.</p>
    <div className="bar tflt" style={{ margin: "0 0 16px", flexWrap: "wrap", gap: 10 }}><span style={{ color: "var(--mute)", fontSize: 13 }}>Filter</span>
      <select className="inp" value={fit} onChange={e => setFit(e.target.value)}><option value="">Any fit</option><option>Yes</option><option>Maybe</option><option>No</option></select>
      <select className="inp" value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
      <select className="inp" value={country} onChange={e => setCountry(e.target.value)}><option value="">All countries</option>{countries.map(c => <option key={c}>{c}</option>)}</select>
      {(fit || cat || country) && <button className="btn" onClick={() => { setFit(""); setCat(""); setCountry(""); }}>Clear</button>}<span className="sp" /><span style={{ color: "var(--mute)", fontSize: 13 }}>{A.n} organisers</span></div>
    <div className="kpis"><K v={A.n} l="Organisers" s={A.fit.map(([k, v]) => k + " " + v).join(" · ")} /><K v={A.evUp} l="Upcoming events" s={A.ev - A.evDated ? A.ev - A.evDated + " events have no readable date" : "all dates read"} /><K v={pct(A.em, A.n) + "%"} l="Have email" s={A.em + " of " + A.n} /><K v={pct(A.ph, A.n) + "%"} l="Have phone" s={A.ph + " of " + A.n} /><K v={pct(A.ad, A.n) + "%"} l="Have address" s={A.ad + " of " + A.n} /><K v={A.avg} l="Average score" s={A.w7 + " scanned in 7 days"} /></div>
    <div className="cards">
      <Card wide t="Upcoming events over time" sub={A.evUp + " upcoming of " + A.ev + " events listed. Past and undated ones are left out"}><div className="seg" style={{ marginBottom: 8 }}>{[["month", "By month"], ["quarter", "By quarter"]].map(([k, t]) => <button key={k} className={grain === k ? "on" : ""} onClick={() => setGrain(k)}>{t}</button>)}</div><Area data={A.mon} /></Card>
      <Card t="Organiser fit" sub="click a slice"><Donut data={A.fit} onPick={k => go("org", k)} /></Card>
      <Card t="Category" sub="click a bar"><HBars data={A.cat} onPick={k => go("cat", k)} /></Card>
      <Card t="Event type"><HBars data={A.ty} /></Card>
      <Card t="Top countries" sub="click a bar"><HBars data={A.cty} onPick={k => go("country", k)} /></Card>
      <Card t="Top cities" sub="click a bar"><HBars data={A.cit} onPick={k => go("city", k)} /></Card>
      <Card t="Data completeness" sub="share of organisers"><HBars unit="%" data={[["Email", pct(A.em, A.n)], ["Phone", pct(A.ph, A.n)], ["Address", pct(A.ad, A.n)], ["Upcoming events", pct(A.evr, A.n)], ["All four", pct(A.full, A.n)]]} onPick={k => ({ Email: () => go("has", "email"), Address: () => go("has", "addr"), "Upcoming events": () => go("has", "ev") })[k]?.()} /></Card>
      <Card t="Score spread" sub="organisers per 10 points"><Cols data={A.sc} color="var(--accent)" /></Card>
      <Card t="How fresh the data is" sub="time since last scan"><Cols data={A.fresh} color="var(--hi)" /></Card>
      <Card wide t="Next upcoming events" sub="earliest first, from readable dates">{A.up.length ? <div className="tl-list">{A.up.map((u, i) => <button key={i} className="tl-ev" onClick={() => open(u.org)}><b>{fmt(u.d)}</b><span>{u.name}</span><small>{u.org.name}{u.venue ? " · " + u.venue : ""}</small></button>)}</div> : <div className="none">No upcoming dated events</div>}</Card>
      <Card wide t="Top 10 organisers by score" sub="click a row to open it"><div className="tl-list">{A.top.map((r, i) => <button key={r.inputUrl} className="tl-ev" onClick={() => open(r)}><b>{i + 1}</b><span>{r.name}</span><small>{r.org} · {(r.events?.list || []).length} events · score {r.overall}</small></button>)}</div></Card>
    </div></div>);
}
