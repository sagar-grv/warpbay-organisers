"use client";
import {useEffect,useState} from "react";
const CATEGORIES=[["all","All companies"],["ready","Ready for sales research"],["confirmed","Confirmed organisers"],["keyword","Keyword-qualified only"],["conflict","Conflicting ownership"],["review","Needs review"],["not-organiser","Not organisers"]];
const LABELS={confirmed:"Confirmed organiser",review:"Needs review","not-organiser":"Not an organiser"};
const STAGES=["New","Researching","Ready","Contacted","Replied","Closed"];
const FILTERS={category:"all",search:"",geo:"",contact:false,upcoming:false};
const num=v=>Number(v||0).toLocaleString();
const safeLink=v=>typeof v==="string"&&/^https?:\/\//i.test(v);
const date=v=>v?String(v).slice(0,10):"Unknown";
export default function LeadDirectory({onBack,onOpenJob,onEvidence,revision,onStage,permissions=[]}){
 const [filters,setFilters]=useState(FILTERS),[page,setPage]=useState(0),[data,setData]=useState(null),[error,setError]=useState(""),[loaded,setLoaded]=useState(""),[format,setFormat]=useState("csv"),[exportPage,setExportPage]=useState(0);
 const query=new URLSearchParams({...filters,page:String(page)}).toString();
 useEffect(()=>{
  const ac=new AbortController();let active=true;
  const timer=setTimeout(async()=>{try{
   const response=await fetch("/api/catalog?"+query,{signal:ac.signal});const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Could not load directory.");
   if(active){setData(result);setLoaded(query);setError("");}
  }catch(e){if(active&&e.name!=="AbortError"){setError(e.message);setLoaded(query);setData(null);}}},160);
  return()=>{active=false;clearTimeout(timer);ac.abort();};
 },[query,revision]);
 const change=(k,v)=>{setFilters(f=>({...f,[k]:v}));setPage(0);setExportPage(0);};
 const ready=loaded===query,rows=ready?data?.rows||[]:[],s=data?.summary;
 const pages=Math.max(1,Math.ceil((data?.total||0)/25)),current=data?.page||0;
 const exportParts=Math.max(1,Math.ceil((data?.total||0)/(data?.exportPageSize||1000)));
 const selectedExportPage=Math.min(exportPage,exportParts-1);
 const exportQuery=new URLSearchParams({...filters,export:format,page:String(selectedExportPage)}).toString();
 return <div className="screen-app">
  <header className="workbench-heading"><div><div className="eyebrow">Company intelligence</div><h1>Lead directory</h1><p>Consolidated company records across all screening jobs. Follow the evidence before outreach.</p></div><button className="btn" onClick={onBack}>Screening jobs</button></header>
  <div className="directory-overview" aria-label="Directory summary and quick filters">{[["Unique companies",s?.unique,"all"],["Confirmed organisers",s?.confirmed,"confirmed"],["Keyword-qualified only",s?.keyword,"keyword"],["Ready for sales research",s?.ready,"ready"],["Conflicts",s?.conflicts,"conflict"]].map(([name,value,category])=><button type="button" className={"directory-metric"+(filters.category===category?" selected":"")} aria-pressed={filters.category===category} key={name} onClick={()=>change("category",category)}><span>{name}</span><strong>{s?num(value):"—"}</strong><small>{filters.category===category?"Current filter":"Filter records"}</small></button>)}</div>
  {s&&<p className="directory-meta"><span>{num(s.observations)} completed observations</span><span>{num(s.unique)} unique domains</span><span>Human review decisions retained</span></p>}
  <section className="card screen-panel focus-result-panel">
   <div className="screen-toolbar"><div><h2>Company records</h2><span className="vs">{ready&&data?num(data.total)+" matching companies":"Loading directory."}</span></div>{permissions.includes("export")&&<div className="focus-export"><label>Format<select aria-label="Company directory export format" value={format} onChange={e=>setFormat(e.target.value)}><option value="csv">CSV</option><option value="xlsx">Excel</option></select></label><label>Export part<input aria-label="Export part" type="number" min="1" max={exportParts} value={selectedExportPage+1} onChange={e=>setExportPage(Math.max(0,Math.min(exportParts-1,(Number(e.target.value)||1)-1)))}/></label><span className="vs">of {num(exportParts)} (up to 1,000 companies each)</span><a className="btn" href={"/api/catalog?"+exportQuery}>Export company directory part {selectedExportPage+1}</a></div>}</div>
   <details className="directory-help"><summary><strong>Qualification & export rules</strong> <span>Understand what each status means</span></summary><p>This is the company directory export across all jobs, not the ranked organiser sheet for a single job. Exports are split into parts of up to 1,000 companies and capped at 3.5 MB; narrower filters help keep downloads small. Ready means confirmed ownership, a source-backed business contact, a screening job within 90 days no unresolved ownership conflict and a pre-outreach sales stage. It does not mean an email address has been deliverability-tested. Event keywords are discovery signals, not ownership proof.</p></details>
   <div className="screen-filters focus-filters directory-filters"><input aria-label="Search directory" placeholder="Company, event, email or domain" value={filters.search} onChange={e=>change("search",e.target.value)}/><select aria-label="Directory category" value={filters.category} onChange={e=>change("category",e.target.value)}>{CATEGORIES.map(([k,l])=><option value={k} key={k}>{l}</option>)}</select><input aria-label="Location" placeholder="Office or event location" value={filters.geo} onChange={e=>change("geo",e.target.value)}/><label><input type="checkbox" checked={filters.contact} onChange={e=>change("contact",e.target.checked)}/> Source-backed contact</label><label><input type="checkbox" checked={filters.upcoming} onChange={e=>change("upcoming",e.target.checked)}/> Upcoming event</label><button className="btn" onClick={()=>{setFilters(FILTERS);setPage(0);}}>Reset</button></div>
   {error&&<p role="alert">{error}</p>}
   <div className="screen-table-scroll"><table className="screen-table focus-results"><thead><tr>{["Company / domain","Ownership and qualification","Business contact","Upcoming event leads","Next action","Source & history"].map(t=><th scope="col" key={t}>{t}</th>)}</tr></thead><tbody>{rows.map(l=><tr key={l.domain}>
    <td><b>{l.fields.company||l.domain}</b><small><a href={l.url} target="_blank" rel="noreferrer">{l.domain}</a></small><small>{[l.fields.city,l.fields.state,l.fields.country].filter(Boolean).join(", ")}</small></td>
    <td><span className={"screen-status status-"+(l.decision==="confirmed"?"true":l.decision==="review"?"null":"false")}>{LABELS[l.decision]}</span>{l.keywordMatched&&<small className="screen-status status-keyword">Keyword-qualified</small>}{l.manual&&<small>Human-reviewed decision</small>}{l.conflict&&<small className="screen-status status-false">Ownership conflict</small>}{l.stale&&<small>Older than 90 days</small>}</td>
    <td>{l.fields.email||"-"}{safeLink(l.sources.email)&&<small><a href={l.sources.email} target="_blank" rel="noreferrer">Email source</a></small>}<small>{l.fields.phone}</small>{safeLink(l.sources.phone)&&<small><a href={l.sources.phone} target="_blank" rel="noreferrer">Phone source</a></small>}</td>
    <td>{l.upcoming.length?l.upcoming.slice(0,2).map((e,i)=><div key={i}><b>{e.name}</b><small>{e.date} {e.eventCity}</small><small>{e.ownershipVerified?"Ownership verified":"Review ownership"} · <a href={e.source} target="_blank" rel="noreferrer">Source</a></small></div>):"-"}</td>
    <td>{l.ready&&<small className="screen-status status-true">Ready for research</small>}<b>{l.nextAction}</b>{l.stage&&!l.conflict&&<><small>Sales stage</small>{permissions.includes("review")?<select aria-label={"Sales stage for "+l.domain} value={l.stage} onChange={e=>onStage(l.jobId,l.url,e.target.value)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select>:<small>{l.stage}</small>}{l.stageJobId!==l.jobId&&<small>Stage retained from an earlier scan</small>}</>}{l.keywordMatched&&<small>{l.keywords.map(k=>k.keyword).join(", ")}</small>}</td>
    <td><button className="btn" onClick={()=>onEvidence(l.jobId,l.url)}>View evidence</button><small>{date(l.jobAt)} · {l.observations} {l.observations===1?"observation":"observations"}</small><button className="btn" onClick={()=>onOpenJob(l.jobId)}>Source job</button>{l.history.length>1&&<details><summary>Scan history</summary>{l.history.map(h=><div key={h.jobId+h.url}><small>{h.jobName} · {date(h.jobAt)} · {LABELS[h.decision]}{h.manual?" (human)":""}</small><button className="btn" onClick={()=>onEvidence(h.jobId,h.url)}>Evidence</button></div>)}{l.observations>l.history.length&&<small>Showing latest 12 observations.</small>}</details>}</td>
   </tr>)}</tbody></table></div>
   {!ready&&<p role="status" className="vs">Loading matching companies.</p>}{ready&&!error&&!rows.length&&<div className="focus-empty"><div className="empty-icon" aria-hidden="true">⌕</div><h3>{s?.unique?"No matching companies":"Your lead directory is empty"}</h3><p className="vs">{s?.unique?"Change or reset your filters to see more companies.":"Screen a list of websites to populate your company directory."}</p><button className="btn" onClick={s?.unique?()=>{setFilters(FILTERS);setPage(0);setExportPage(0);}:onBack}>{s?.unique?"Reset filters":"Go to screening jobs"}</button></div>}
   {ready&&pages>1&&<div className="screen-toolbar focus-pagination"><button className="btn" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current+1} of {pages}</span><button className="btn" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div>}
  </section>
 </div>;
}
