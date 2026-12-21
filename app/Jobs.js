"use client";
import {useEffect,useState,useCallback} from "react";
import {parse} from "./Importer";
import {normalize,FIELDS,label} from "../lib/screen-shared";
const depths=[[1,"Homepage","Homepage only"],[2,"Internal pages","Homepage and relevant navigation"],[3,"External homepages","Depth 2 plus linked external homepages"]];
const categories=["All","TRUE","FALSE","NULL","FAILED","QUEUED","RUNNING","RETRY","CANCELLED"];
const post=async body=>{const r=await fetch("/api/jobs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw new Error(j.error||"Request failed");return j;};
const sum=(jobs,k)=>jobs.reduce((n,j)=>n+(j.counts?.[k]||0),0);
function Input({onCreate,aiAvailable}) {
  const [name,setName]=useState(""),[sheets,setSheets]=useState({}),[sheet,setSheet]=useState(""),[column,setColumn]=useState(0),[header,setHeader]=useState(true),[pasted,setPasted]=useState("");
  const [depth,setDepth]=useState(1),[mode,setMode]=useState("hybrid"),[conditions,setConditions]=useState(""),[fields,setFields]=useState(["company","website","email","phone","address","events","event_category"]),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
  const rows=sheets[sheet]||[];
  const raw=rows.length?rows.slice(header?1:0).map(r=>String(r[column]||"")).filter(Boolean):pasted.split(/[\r\n,;\s]+/).filter(Boolean);
  const preview=normalize(raw);
  function choose(data,key){
    const r=data[key]||[],head=r[0]||[];
    const detected=head.findIndex(v=>/^(website|url|domain|site|website url)$/i.test(String(v).trim()));
    const first=detected>=0?detected:Math.max(0,head.findIndex(v=>/^https?:\/\//i.test(String(v))));
    setSheets(data);setSheet(key);setColumn(first);setHeader(detected>=0);
  }
  async function pick(file){
    if(!file)return;
    try{
      let data;
      if(/\.xlsx?$/i.test(file.name)){
        const X=await import("xlsx");const wb=X.read(await file.arrayBuffer());
        data=Object.fromEntries(wb.SheetNames.map(n=>[n,X.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:""})]));
      }else data={[file.name]:parse(await file.text())};
      choose(data,Object.keys(data)[0]);setName(file.name.replace(/\.\w+$/,""));setPasted("");setMsg("");
    }catch(e){setMsg("Could not read file: "+e.message);}
  }
  async function submit(){
    setBusy(true);setMsg("");
    try{
      const result=await post({name,urls:raw,depth,conditions:mode==="rules"?"":conditions,fields,mode});
      onCreate(result.jobId,result.dispatch&&!result.dispatch.queued?"Job saved. Connect or start the worker to process it.":"Job queued.");
    }catch(e){setMsg(e.message);}finally{setBusy(false);}
  }
  return <div className="screen-grid">
    <section className="card screen-panel">
      <h2>Website input</h2><p className="vs">Upload a CSV or workbook, or paste a list of website URLs.</p>
      <label className="btn pri">Upload file<input hidden type="file" accept=".csv,.xlsx,.xls" onChange={e=>pick(e.target.files[0])}/></label>
      {rows.length>0?<div className="screen-form"><label>Sheet<select value={sheet} onChange={e=>choose(sheets,e.target.value)}>{Object.keys(sheets).map(n=><option key={n}>{n}</option>)}</select></label>
        <label>Website column<select value={column} onChange={e=>setColumn(+e.target.value)}>{(rows[0]||[]).map((h,i)=><option key={i} value={i}>{String(h||"Column "+(i+1))}</option>)}</select></label>
        <label><input type="checkbox" checked={header} onChange={e=>setHeader(e.target.checked)}/> First row contains headers</label><button className="btn" onClick={()=>setSheets({})}>Clear file</button></div>:<textarea rows={7} value={pasted} onChange={e=>setPasted(e.target.value)} placeholder={"example.com\nhttps://another-company.com"}/>}
      <div className="screen-preview"><b>{preview.urls.length} valid websites</b><span>{preview.dup} duplicates · {preview.bad} invalid</span></div>
      {preview.urls.slice(0,5).map(u=><div className="screen-url" key={u}>{u}</div>)}
    </section>
    <section className="card screen-panel">
      <h2>Screening configuration</h2><label>Job name<input value={name} onChange={e=>setName(e.target.value)} placeholder="December prospects"/></label>
      <h3>Crawl depth</h3>{depths.map(([d,t,desc])=><label key={d} className="screen-radio"><input type="radio" checked={d===depth} onChange={()=>setDepth(d)}/><span><b>Depth {d} · {t}</b><small>{desc}</small></span></label>)}
      <label>AI processing mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="hybrid">Hybrid (recommended)</option><option value="rules">Rules only</option><option value="ai">AI-assisted every website</option></select></label>{!aiAvailable&&<p className="vs">No AI provider configured. Hybrid uses rules and sends ambiguous cases to review.</p>}
      <label>Custom screening conditions<textarea rows={3} value={conditions} onChange={e=>setConditions(e.target.value)} placeholder="Optional additional criteria" disabled={mode==="rules"}/></label>
      <details><summary>Requested output fields ({fields.length})</summary><div className="screen-fields">{FIELDS.map(([k,t])=><label key={k}><input type="checkbox" checked={fields.includes(k)} onChange={e=>setFields(e.target.checked?[...fields,k]:fields.filter(x=>x!==k))}/>{t}</label>)}</div></details>
      <button className="btn pri" disabled={busy||!preview.urls.length||raw.length>10000} onClick={submit}>{busy?"Creating…":"Create job · "+preview.urls.length+" websites"}</button>
      {msg&&<p role="alert">{msg}</p>}
    </section>
  </div>;
}
function Evidence({id,row,onClose,onReview}){
  const [pages,setPages]=useState([]),[reason,setReason]=useState(""),[error,setError]=useState(""),[classification,setClassification]=useState("null");
  useEffect(()=>{let mounted=true;fetch("/api/jobs?"+new URLSearchParams({id,evidence:row.url})).then(r=>r.json()).then(j=>{if(mounted)setPages(j.pages||[]);}).catch(()=>{if(mounted)setError("Could not load evidence");});return()=>{mounted=false;};},[id,row.url]);
  return <aside className="card screen-panel screen-evidence"><div className="screen-toolbar"><h2>Source evidence</h2><button className="btn" onClick={onClose}>Close</button></div><b>{row.url}</b><p>{row.r?.reason||row.error}</p>
    <div className="screen-fields">{FIELDS.map(([k,t])=><label key={k}>{t}<b>{row.r?.fields?.[k]||"—"}</b>{row.r?.fieldSources?.[k]&&<small><a href={row.r.fieldSources[k]} target="_blank" rel="noreferrer">Source</a></small>}</label>)}</div><h3>ICP volume score</h3><p>{Object.entries(row.r?.scoreParts||{}).map(([key,value])=>key+" "+value+"/25").join(" · ")}</p>
    <h3>Role evidence</h3>{row.r?.evidence?.role?.map((e,i)=><div key={i}><a href={e.url} target="_blank" rel="noreferrer">{e.url}</a><p>{e.excerpt}</p></div>)}
    <h3>Crawled pages</h3>{pages.map((p,i)=><details key={i}><summary>{p.external?"External · ":"Own · "}{p.url}</summary><small>{p.httpStatus} · {p.fetchedAt}</small><p className="screen-excerpt">{p.error||p.text}</p></details>)}
    {row.status==="done"&&<div className="screen-form"><h3>Human review</h3><select value={classification} onChange={e=>setClassification(e.target.value)}><option value="true">TRUE — organiser</option><option value="false">FALSE — non-organiser</option><option value="null">NULL — unverified</option></select><textarea placeholder="Evidence-based review reason" value={reason} onChange={e=>setReason(e.target.value)}/><button className="btn" onClick={async()=>{try{await post({action:"reclassify",id,url:row.url});onReview();}catch(e){setError(e.message);}}}>Re-evaluate stored pages</button><button className="btn pri" disabled={!reason.trim()} onClick={async()=>{try{await post({action:"review",id,url:row.url,organizer:JSON.parse(classification),reason});onReview();}catch(e){setError(e.message);}}}>Save review</button></div>}{error&&<p role="alert">{error}</p>}
  </aside>;
}
export default function Jobs(){
  const [aiAvailable,setAiAvailable]=useState(false);
  const [jobs,setJobs]=useState([]),[id,setId]=useState(""),[detail,setDetail]=useState(null),[view,setView]=useState("overview"),[category,setCategory]=useState("All"),[search,setSearch]=useState(""),[page,setPage]=useState(0),[evidence,setEvidence]=useState(null),[msg,setMsg]=useState("");
  const [geo,setGeo]=useState(""),[event,setEvent]=useState(""),[minScore,setMinScore]=useState(""),[minConfidence,setMinConfidence]=useState(""),[contacts,setContacts]=useState(false),[upcoming,setUpcoming]=useState(false);
  const load=useCallback(async()=>{try{const j=await (await fetch("/api/jobs")).json();if(j.error)throw new Error(j.error);setJobs(j.jobs||[]);setAiAvailable(Boolean(j.aiConfigured));}catch(e){setMsg(e.message);}},[]);
  const loadDetail=useCallback(async()=>{if(!id)return;try{const j=await (await fetch("/api/jobs?id="+encodeURIComponent(id))).json();if(j.error)throw new Error(j.error);setDetail(j);}catch(e){setMsg(e.message);}},[id]);
  useEffect(()=>{load();loadDetail();const t=setInterval(()=>{load();loadDetail();},4000);return()=>clearInterval(t);},[load,loadDetail]);
  const select=(jobId,tab="results")=>{setId(jobId);setDetail(null);setView(tab);setCategory("All");setPage(0);setEvidence(null);};
  const list=detail?.rows||[];
  const results=list.filter(r=>{
    const status=label(r),f=r.r?.fields||{};
    if(view==="review"&&status!=="NULL"&&status!=="FAILED")return false;
    if(view==="sales"&&status!=="TRUE")return false;
    if(category!=="All"&&status!==category)return false;
    if(geo&&!([f.country,f.state,f.city].join(" ").toLowerCase().includes(geo.toLowerCase())))return false;
    if(event&&!String(f.event_category||"").toLowerCase().includes(event.toLowerCase()))return false;
    if(minScore&&Number(r.r?.score||0)<Number(minScore))return false;
    if(minConfidence&&Number(r.r?.confidence||0)<Number(minConfidence))return false;
    if(contacts&&!f.email&&!f.phone)return false;
    if(upcoming&&!r.r?.upcomingEvents?.length)return false;
    return !search||[r.url,f.company,r.r?.reason].join(" ").toLowerCase().includes(search.toLowerCase());
  });
  async function action(a){
    if(a==="cancel"&&!confirm("Cancel remaining queued and active tasks? Completed results will be retained."))return;
    try{await post({action:a,id});await load();await loadDetail();setMsg("Job updated.");}catch(e){setMsg(e.message);}
  }
  const stage=async(row,value)=>{try{await post({action:"stage",id,url:row.url,stage:value});loadDetail();}catch(e){setMsg(e.message);}};
  const processed=jobs.reduce((n,j)=>n+j.total-(j.counts?.waiting||0)-(j.counts?.cancelled||0),0);
  return <div className="screen-app">
    <div className="screen-toolbar"><div><h1 className="vt">Lead intelligence</h1><p className="vs">Website screening and organiser intelligence</p></div><button className="btn pri" onClick={()=>{setView("new");setEvidence(null);}}>New job</button></div>
    <div className="bar">{[["overview","Overview"],["new","New job"],["jobs","Jobs"],["results","Organisers"],["review","Review"],["sales","Sales leads"]].map(([k,l])=><button key={k} className={"btn"+(view===k?" on":"")} disabled={["results","review","sales"].includes(k)&&!id} onClick={()=>{setView(k);setPage(0);setCategory("All");}}>{l}</button>)}</div>
    {msg&&<p className="vs" role="status">{msg}</p>}
    {view==="new"&&<Input aiAvailable={aiAvailable} onCreate={(jobId,m)=>{select(jobId);setMsg(m);load();}}/>}
    {view==="overview"&&<><div className="screen-kpis">{[["Processed",processed],["Verified organisers",sum(jobs,"organizer")],["Non-organisers",sum(jobs,"notOrganizer")],["Unverified",sum(jobs,"unverified")],["Failed",sum(jobs,"failed")],["Upcoming events",jobs.reduce((n,j)=>n+(j.metrics?.upcoming||0),0)],["AI calls",jobs.reduce((n,j)=>n+(j.metrics?.aiCalls||0),0)],["Avg processing",processed?Math.round(jobs.reduce((n,j)=>n+(j.metrics?.averageMs||0)*(j.total-(j.counts?.waiting||0)),0)/processed)+" ms":"—"]].map(([l,v])=><div key={l} className="card screen-metric"><span>{l}</span><strong>{v}</strong></div>)}</div><h2>Recent jobs</h2></>}
    {["overview","jobs"].includes(view)&&<div className="card screen-panel">{jobs.length===0?<p>No screening jobs yet.</p>:jobs.map(j=><button className="screen-job" key={j.id} onClick={()=>select(j.id)}><span><b>{j.name}</b><small>{j.id} · Depth {j.depth} · {j.mode||"legacy"}</small></span><span className="screen-progress"><progress max={j.total||1} value={j.total-(j.counts?.waiting||0)}/><small>{j.total-(j.counts?.waiting||0)}/{j.total}</small></span><span>{j.state}</span></button>)}</div>}
    {["results","review","sales"].includes(view)&&detail&&<>
      <section className="card screen-panel"><div className="screen-toolbar"><div><h2>{detail.job.name}</h2><p className="vs">{detail.job.id} · Depth {detail.job.depth} · {detail.state}</p></div><select value={id} onChange={e=>select(e.target.value,view)}>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></div>
      <progress className="screen-wide" max={detail.job.total||1} value={detail.job.total-(detail.counts.waiting||0)}/><div className="screen-toolbar"><p>{detail.job.total-detail.counts.waiting} / {detail.job.total} processed or cancelled · {detail.counts.waiting} remaining {detail.metrics?.etaSeconds!==null&&detail.metrics?.etaSeconds!==undefined&&detail.counts.waiting? " · est. "+Math.ceil(detail.metrics.etaSeconds/60)+" min sequential":""}</p>{!detail.legacy&&<div className="bar">{detail.state==="paused"?<button className="btn" onClick={()=>action("resume")}>Resume</button>:<button className="btn" disabled={!detail.counts.waiting} onClick={()=>action("pause")}>Pause</button>}<button className="btn" disabled={!detail.counts.waiting} onClick={()=>action("cancel")}>Cancel</button></div>}</div>
      <div className="screen-kpis">{[["TRUE",detail.counts.organizer],["FALSE",detail.counts.notOrganizer],["NULL",detail.counts.unverified],["FAILED",detail.counts.failed],["AI calls",detail.metrics?.aiCalls||0],["Upcoming events",detail.metrics?.upcoming||0],["AI tokens",(detail.metrics?.inputTokens||0)+(detail.metrics?.outputTokens||0)],["Est. AI cost",detail.metrics?.costUsd==null?"—":"$"+detail.metrics.costUsd.toFixed(4)]].map(([l,v])=><div className="screen-metric" key={l}><span>{l}</span><strong>{v}</strong></div>)}</div>
      <div className="bar">{[["organizers","Organisers"],["unverified","Unverified"],["failed","Failed"],["all","Complete results"]].map(([k,l])=><span key={k}><a className="btn" href={"/api/jobs?"+new URLSearchParams({id,export:k})}>{l} CSV</a> <a className="btn" href={"/api/jobs?"+new URLSearchParams({id,export:k,format:"xlsx"})}>Excel</a></span>)}</div></section>
      <section className="card screen-panel"><div className="screen-toolbar"><h2>{view==="sales"?"Verified sales leads":view==="review"?"Review queue":"Job results"}</h2><span>{results.length} matching</span></div>
      <div className="screen-filters"><input aria-label="Search" placeholder="Search website or company" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/><select aria-label="Classification" value={category} onChange={e=>{setCategory(e.target.value);setPage(0);}}>{categories.map(c=><option key={c}>{c}</option>)}</select><input placeholder="Country, state or city" value={geo} onChange={e=>{setGeo(e.target.value);setPage(0);}}/><input placeholder="Event category" value={event} onChange={e=>{setEvent(e.target.value);setPage(0);}}/><input type="number" min="0" max="100" placeholder="Min ICP score" value={minScore} onChange={e=>{setMinScore(e.target.value);setPage(0);}}/><input type="number" min="0" max="100" placeholder="Min confidence" value={minConfidence} onChange={e=>{setMinConfidence(e.target.value);setPage(0);}}/><label><input type="checkbox" checked={contacts} onChange={e=>{setContacts(e.target.checked);setPage(0);}}/> Contact available</label><label><input type="checkbox" checked={upcoming} onChange={e=>{setUpcoming(e.target.checked);setPage(0);}}/> Upcoming events</label></div>
      <div className="screen-table-scroll"><table className="screen-table"><thead><tr>{["Website / company","Classification","Contact","Event","ICP",view==="sales"?"Stage and next action":"Reason","Evidence"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{results.slice(page*25,page*25+25).map(r=><tr key={r.url}><td><b>{r.r?.fields?.company||r.url}</b><small>{r.url}</small></td><td><span className={"screen-status status-"+label(r).toLowerCase()}>{label(r)}</span></td><td>{r.r?.fields?.email||"—"}<small>{r.r?.fields?.phone}</small></td><td>{r.r?.upcomingEvents?.map(e=>e.name+" · "+e.date).join("; ")||r.r?.fields?.event||"—"}</td><td>{r.r?.score??"—"}<small>Confidence {r.r?.confidence??"—"}</small></td><td>{view==="sales"?<><select value={r.r?.stage||"New"} onChange={e=>stage(r,e.target.value)}>{["New","Researching","Ready","Contacted","Replied","Closed"].map(t=><option key={t}>{t}</option>)}</select><small>{r.r?.upcomingEvents?.length?"Suggested: Event app, registration and matchmaking":"Suggested: Verify event calendar and confirm fit"}</small><small>{r.r?.fields?.email||r.r?.fields?.phone?"Review contacts and prepare tailored outreach":"Identify organiser business contact"}</small></>:r.r?.reason||r.error||"Waiting for worker"}</td><td><button className="btn" onClick={()=>setEvidence(r)}>View</button></td></tr>)}</tbody></table></div>
      {results.length===0&&<p className="vs">No matching results.</p>}<div className="screen-toolbar"><button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil(results.length/25))}</span><button className="btn" disabled={(page+1)*25>=results.length} onClick={()=>setPage(page+1)}>Next</button></div></section>
      {evidence&&<Evidence id={id} row={evidence} onClose={()=>setEvidence(null)} onReview={()=>{setEvidence(null);loadDetail();load();}}/>}
    </>}
  </div>;
}
