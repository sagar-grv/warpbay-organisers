"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {parse} from "./Importer";
import LeadDirectory from "./LeadDirectory";
import {worksheetInfo,websiteValues,dataWorksheets} from "../lib/screen-import";
import {normalize,FIELDS,label,MAX_URLS,RESULT_PAGE_SIZE,RESULT_FILTERS,filterCategories,FAILURE_CATEGORIES,SALES_STAGES,getDiscoveredEvents,priorityScore,keywordMatched} from "../lib/screen-shared";

const CORE_FIELDS=["company","organiser","website","meta_title","meta_description","description","email","phone","address","country","state","city","event_category","events","event","event_date","event_venue","event_city","event_region","event_country","event_end","event_source","event_history","event_website","domain_match"];
const DEPTHS=[[1,"Quick homepage","Fast check. May miss events and contacts on other pages."],[2,"Company and events","Recommended for lead research. Checks contacts, portfolios and event pages."],[3,"Linked sites","Also visits linked sites. External pages cannot prove ownership."]];
const STATUS={TRUE:"Confirmed organiser",KEYWORD:"Keyword-qualified only",FALSE:"Not an organiser",NULL:"Needs review",FAILED:"Failed",QUEUED:"Queued",RUNNING:"Screening",RETRY:"Retrying",CANCELLED:"Cancelled"};
const STAGES=SALES_STAGES;
const PAGE_SIZE=RESULT_PAGE_SIZE;
const EMPTY=[];
const ALL_SHEETS="__all_data_sheets__";
const FILTERS=RESULT_FILTERS;

async function api(path,options={}){
  const res=await fetch(path,options),data=await res.json();
  if(!res.ok)throw new Error(data.error||"Request failed");
  return data;
}
const post=body=>api("/api/jobs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
const sum=(jobs,key)=>jobs.reduce((n,j)=>n+(j.counts?.[key]||0),0);
const number=n=>Number(n||0).toLocaleString();
function Status({row}){const s=label(row);return <><span className={"screen-status status-"+s.toLowerCase()}>{STATUS[s]||s}</span>{keywordMatched(row)&&s!=="TRUE"&&<small className="screen-status status-null">Keyword-qualified</small>}{row.r?.mlReview?.qualified&&s!=="TRUE"&&<small className="screen-status status-null">ML-assisted review</small>}</>;}
function ResultEventCell({row,view}){
  const list=view==='events'?getDiscoveredEvents(row.r):row.r?.upcomingEvents||[];
  if(!list.length)return row.r?.fields?.event||'—';
  return <>{list.slice(0,3).map((e,i)=><div key={i}><strong>{e.name}</strong><small>{[e.date,e.venue,e.eventCity,e.eventRegion,e.eventCountry].filter(Boolean).join(' · ')}</small>{view==='events'&&<small>{e.ownershipVerified?'Ownership verified':'Ownership needs review'}{e.source&&/^https?:/i.test(e.source)&&<> · <a href={e.source} target="_blank" rel="noreferrer">Source</a></>}</small>}</div>)}{list.length>3&&<small>+{list.length-3} more in View</small>}</>;
}
function ReviewPriorityCell({row}){
 if(row.status==='failed')return <small>Technical failure</small>;
 const priority=row.r?.reviewPriority;
 if(!priority)return <small>Re-evaluate to prioritise</small>;
 return <><b>{priority.band[0].toUpperCase()+priority.band.slice(1)} · {priorityScore(row)}</b><small>Review priority, not confidence</small></>;
}
function JobStatus({state}){const text={queued:"Waiting for worker",running:"Screening",paused:"Paused",complete:"Complete","complete with errors":"Complete with failures",cancelled:"Cancelled"}[state]||state;return <span className={"job-state job-state-"+String(state).replaceAll(" ","-")}>{text}</span>;}

function Input({onCreate,onCancel,aiAvailable,initial}){
  const [name,setName]=useState(initial?.name||"");
  const [sheets,setSheets]=useState({}),[sheet,setSheet]=useState(""),[column,setColumn]=useState(0),[header,setHeader]=useState(true);
  const [pasted,setPasted]=useState(initial?.urls?.join("\n")||"");
  const [depth,setDepth]=useState(initial?.depth||2);
  const [mode,setMode]=useState(initial?.mode||"hybrid"),[conditions,setConditions]=useState(initial?.conditions||"");
  const [fields,setFields]=useState(initial?.fields?.length?initial.fields:CORE_FIELDS);
  const [msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
  const sheetsInfo=useMemo(()=>dataWorksheets(sheets),[sheets]);
  const rows=useMemo(()=>sheet===ALL_SHEETS?EMPTY:worksheetInfo(sheets[sheet]||EMPTY).rows,[sheet,sheets]);
  const raw=useMemo(()=>sheet===ALL_SHEETS?sheetsInfo.flatMap(info=>info.values):rows.length?websiteValues({rows,column,header}):pasted.split(/[\r\n,;\s]+/).filter(Boolean),[sheet,sheetsInfo,rows,header,column,pasted]);
  const preview=useMemo(()=>normalize(raw),[raw]);

  function choose(data,key){
    const info=worksheetInfo(data[key]||EMPTY);
    setSheets(data);setSheet(key);setColumn(info.column);setHeader(info.header);
  }

  async function pick(file){
    if(!file)return;
    try{
      let data;
      if(/\.xlsx?$/i.test(file.name)){
        const X=await import("xlsx"),wb=X.read(await file.arrayBuffer());
        data=Object.fromEntries(wb.SheetNames.map(n=>[n,X.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:""})]));
      }else data={[file.name]:parse(await file.text())};
      if(!Object.keys(data).length)throw new Error("No sheets found");
      const detected=dataWorksheets(data);choose(data,detected.length>1?ALL_SHEETS:detected[0]?.name||Object.keys(data)[0]);setName(file.name.replace(/\.\w+$/,""));setPasted("");setMsg("");
    }catch(e){setMsg("Could not read file: "+e.message);}
  }

  async function submit(){
    setBusy(true);setMsg("");
    try{
      const activeMode=aiAvailable?mode:"rules";
      const result=await post({name:name.trim(),urls:raw,depth,conditions:activeMode==="rules"?"":conditions,fields,mode:activeMode});
      onCreate(result.jobId,result.dispatch&&!result.dispatch.queued?"Job saved. Connect or start the worker to process it.":"Job saved.");
    }catch(e){setMsg(e.message);}finally{setBusy(false);}
  }

  return <div className="focus-input">
    <div className="screen-toolbar focus-heading"><div><h1>New screening job</h1><p className="vs">Find genuine event organisers in a batch of websites.</p></div><button className="btn" onClick={onCancel}>Back to jobs</button></div>
    {initial&&<div className="focus-notice">This is a separate retry job. The original screening results will remain available.</div>}
    <div className="screen-grid">
      <section className="card screen-panel">
        <h2>Websites</h2><p className="vs">Upload a CSV or Excel list, or paste website addresses.</p>
        <div className="focus-upload"><input className="focus-file-input" id="screen-file" type="file" accept=".csv,.xlsx,.xls" onChange={e=>pick(e.target.files[0])}/><label className="btn focus-file" htmlFor="screen-file">Upload CSV or Excel file</label></div>
        {Object.keys(sheets).length>0?<div className="screen-form">
          <label>Worksheet<select value={sheet} onChange={e=>choose(sheets,e.target.value)}>{sheetsInfo.length>1&&<option value={ALL_SHEETS}>All data worksheets ({sheetsInfo.length})</option>}{Object.keys(sheets).map(n=><option key={n}>{n}</option>)}</select></label>
          {sheet===ALL_SHEETS?<p className="vs">{sheetsInfo.map(info=>`${info.name.trim()} — ${number(info.valid)} websites`).join(" · ")}</p>:<><label>Website column<select value={column} onChange={e=>setColumn(+e.target.value)}>{Array.from({length:Math.max(...rows.slice(0,10).map(r=>r.length),1)},(_,i)=><option key={i} value={i}>{header?String(rows[0]?.[i]||"Column "+(i+1)):"Column "+(i+1)}</option>)}</select></label>
          <label><input type="checkbox" checked={header} onChange={e=>setHeader(e.target.checked)}/> First row contains headers</label></>}
          <button className="btn" onClick={()=>{setSheets({});setSheet("");}}>Clear file</button>
        </div>:<textarea aria-label="Website addresses" rows={8} value={pasted} onChange={e=>setPasted(e.target.value)} placeholder={"example.com\nhttps://another-company.com"}/>}
        <div className="screen-preview"><b>{number(preview.urls.length)} valid websites</b><span>{number(preview.dup)} duplicates · {number(preview.bad)} invalid</span></div>
        {preview.urls.slice(0,5).map(u=><div className="screen-url" key={u}>{u}</div>)}
        {preview.urls.length>5&&<small className="vs">And {number(preview.urls.length-5)} more</small>}
        {raw.length>MAX_URLS&&<p role="alert">A job can contain up to {number(MAX_URLS)} website addresses.</p>}
      </section>
      <section className="card screen-panel">
        <h2>Screening settings</h2>
        <label>Job name<input value={name} onChange={e=>setName(e.target.value)} placeholder="Exhibition prospects"/></label>
        <h3>How thoroughly should we screen?</h3>
        {DEPTHS.map(([d,t,desc])=><label key={d} className={"screen-radio"+(d===depth?" is-selected":"")}><input type="radio" name="depth" checked={d===depth} onChange={()=>setDepth(d)}/><span><b>{t}{d===2&&<small className="focus-rec">Recommended</small>}</b><small>{desc}</small></span></label>)}
        <details className="focus-advanced"><summary>Advanced settings</summary>
          {!aiAvailable&&<p className="vs">Rules run first. For uncertain sites, open Review → View to check evidence or request AI review when available.</p>}
          {aiAvailable&&<><label>Analysis mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="hybrid">Hybrid (recommended)</option><option value="rules">Rules only</option><option value="ai">AI-assisted every website</option></select></label>
          <label>Custom screening conditions<textarea rows={3} value={conditions} onChange={e=>setConditions(e.target.value)} placeholder="Optional additional criteria" disabled={mode==="rules"}/></label></>}
          <h3>Export fields</h3>
          <div className="screen-fields">{FIELDS.map(([k,t])=><label key={k}><input type="checkbox" checked={fields.includes(k)} onChange={e=>setFields(e.target.checked?[...fields,k]:fields.filter(x=>x!==k))}/>{t}</label>)}</div>
        </details>
        <button className="btn pri focus-submit" disabled={busy||!preview.urls.length||raw.length>MAX_URLS||!fields.length} onClick={submit}>{busy?"Creating…":"Screen "+number(preview.urls.length)+" websites"}</button>
        {msg&&<p role="alert">{msg}</p>}
      </section>
    </div>
  </div>;
}

function Evidence({id,row,onClose,onReview,job,onRescan,workerReview}){
  const [depth,setDepth]=useState(Math.min(3,Number(job.depth||1)+1));
  async function rescan(useAI=false){
    setSaving(true);setError("");
    try{
      const result=await post({reviewOf:useAI?id:undefined,name:(useAI?"AI review · ":"")+"Depth "+depth+" - "+new URL(row.url).hostname,urls:[row.url],depth,fields:job.fields,mode:useAI?"ai":"rules",conditions:""});
      onRescan(result.jobId);
    }catch(e){setError(e.message);setSaving(false);}
  }
  const dialog=useRef(null);
  const [pages,setPages]=useState([]),[reason,setReason]=useState(""),[error,setError]=useState(""),[classification,setClassification]=useState(String(row.r?.organizer??null)),[saving,setSaving]=useState(false),[loading,setLoading]=useState(true);
  useEffect(()=>{
    const previous=document.activeElement;
    const panel=dialog.current;
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    panel?.querySelector("button")?.focus();
    function keydown(event){
      if(event.key==="Escape"){event.preventDefault();onClose();return;}
      if(event.key!=="Tab")return;
      const items=[...panel.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary')].filter(item=>item.getClientRects().length);
      const first=items[0],last=items.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }
    panel?.addEventListener("keydown",keydown);
    return()=>{panel?.removeEventListener("keydown",keydown);document.body.style.overflow=overflow;previous?.focus?.();};
  },[onClose]);
  useEffect(()=>{
    const controller=new AbortController();
    api("/api/jobs?"+new URLSearchParams({id,evidence:row.url}),{signal:controller.signal}).then(data=>{setPages(data.pages||[]);setLoading(false);}).catch(e=>{if(e.name!=="AbortError"){setError(e.message);setLoading(false);}});
    return()=>controller.abort();
  },[id,row.url]);
  const facts=FIELDS.filter(([k])=>row.r?.fields?.[k]&&!["events","event_history"].includes(k));
  async function review(action){
    setSaving(true);setError("");
    try{await post({action,id,url:row.url,organizer:JSON.parse(classification),reason});onReview();}
    catch(e){setError(e.message);}finally{setSaving(false);}
  }
  return <div className="focus-overlay" onClick={onClose}><aside ref={dialog} className="card screen-panel screen-evidence" role="dialog" aria-modal="true" aria-label="Source evidence" onClick={e=>e.stopPropagation()}>
    <div className="screen-toolbar"><div><small className="vs">Source evidence</small><h2>{row.r?.fields?.company||row.url}</h2></div><button className="btn" onClick={onClose}>Close</button></div>
    <Status row={row}/> <a href={row.url} target="_blank" rel="noreferrer">{row.url}</a>
    <p>{row.r?.reason||row.error||"No evidence recorded yet."}</p>
    {row.r?.mlReview&&<details className="focus-advanced"><summary>Offline ML review: {Math.round(row.r.mlReview.score*100)}% model score</summary><p>{row.r.mlReview.qualified?"The offline classifier and ownership signals agree. Confirm the source before changing the organiser decision.":"Not enough model and ownership evidence to prioritise verification."} A model score is not a verified ownership probability.</p>{(row.r.mlReview.witness||[]).map((signal,i)=><div key={i}>{signal.reason} · <a href={signal.source} target="_blank" rel="noreferrer">Source</a></div>)}</details>}
    {keywordMatched(row)&&<details className="focus-advanced"><summary>Keyword qualification ({row.r.keywordQualification.matches.length} matched)</summary><p>These phrases qualify this website for the Verified leads workspace. They do not prove organiser ownership.</p>{row.r.keywordQualification.matches.map(m=><div className="focus-quote" key={m.keyword}><b>{m.keyword}</b> · <a href={m.source} target="_blank" rel="noreferrer">Source</a><p>{m.excerpt}</p></div>)}</details>}
    {row.r?.organizer===null&&row.r?.reviewPriority&&<details className="focus-advanced"><summary>Review priority: {row.r.reviewPriority.band} ({row.r.reviewPriority.score}/100)</summary><p>Ranks candidates for manual review, not organiser confidence.</p>{row.r.reviewPriority.signals.map((signal,i)=><div key={i}>{signal.reason}{signal.source&&/^https?:/i.test(signal.source)&&<> · <a href={signal.source} target="_blank" rel="noreferrer">Source</a></>}</div>)}</details>}
    {row.r?.ai?.calls>0&&<p className="focus-notice">{row.r.ai.failed?"AI unavailable · sources preserved":row.r.ai.unsupported?"AI suggestion withheld · insufficient supporting evidence":"AI review completed · verify the quoted evidence"}</p>}
    {(row.r?.discoveredEvents||row.r?.events)?.length>0&&<section className="event-records"><h3>Discovered events</h3>{(row.r.discoveredEvents||row.r.events).map((event,i)=><article key={i}>
      <strong>{event.name}</strong>{event.ownershipVerified===false&&<small>Organiser ownership needs review</small>}<small>{[event.timing,event.date,event.endDate].filter(Boolean).join(" · ")}</small>
      <div>{[event.venue,event.eventCity,event.eventRegion,event.eventCountry].filter(Boolean).join(", ")||"Location unconfirmed"}</div>
      {event.organizer&&<div>Organised by {event.organizer}</div>}
      {event.source&&/^https?:/i.test(event.source)&&<a href={event.source} target="_blank" rel="noreferrer">Event source</a>}
    </article>)}</section>}
    {facts.length>0&&<><h3>Company and event details</h3><div className="screen-fields">{facts.map(([k,t])=><label key={k}>{t}<b>{row.r.fields[k]}</b>{row.r?.fieldSources?.[k]&&<small><a href={row.r.fieldSources[k]} target="_blank" rel="noreferrer">Source</a></small>}</label>)}</div></>}
    {row.r?.missing?.length>0&&<p className="vs">Missing fields: {row.r.missing.map(k=>FIELDS.find(f=>f[0]===k)?.[1]||k).join(", ")}</p>}
    {row.r?.scoreParts&&<details className="focus-advanced"><summary>ICP score breakdown · {row.r.score}/100</summary>
      <p>Measures event evidence and page access at depth {job.depth}. Email and phone do not contribute to this score.</p>
      {Object.entries({upcoming:"Upcoming events with a future date",eventPages:"Pages with recognised events",details:"Event dates and venues",links:"Share of internal pages successfully read"}).map(([k,label])=><div key={k}><b>{row.r.scoreParts[k]}/25</b> · {label}</div>)}
      {!row.r.scoreParts.eventPages&&<p>No qualifying event pages found in this scan. The company may still organise events.</p>}
    </details>}
    {row.status==="done"&&row.r?.organizer==null&&<section className="screen-form">
      <h3>Re-evaluate this website</h3>
      <label>Scan depth (current: {job.depth})<select className="inp" value={depth} onChange={e=>setDepth(Number(e.target.value))}>{DEPTHS.map(([n,t])=><option key={n} value={n}>{n} · {t}</option>)}</select></label>
      <small>{DEPTHS[depth-1][2]}. Saves a separate job and keeps this result.</small>
      <button type="button" className="btn pri" disabled={saving} onClick={()=>rescan()}>Rescan this website</button>
      {workerReview&&<><button className="btn" disabled={saving} onClick={()=>rescan(true)}>Rescan with AI review</button><small>Checks this site’s public evidence with NVIDIA. Unconfirmed claims stay in review. Uses one AI request per attempt.</small></>}
    </section>}
    <h3>Why this classification?</h3>
    {row.r?.evidence?.role?.some(e=>e.role==="provider")&&row.r.evidence.role.some(e=>e.role==="organiser")&&<p className="focus-notice">Mixed evidence. Confirm who runs the event before outreach.</p>}
    {row.r?.evidence?.role?.length?row.r.evidence.role.map((e,i)=><div className="focus-quote" key={i}><b>{e.role==="provider"?"Service provider":e.role==="organiser"?"Organiser":"Other evidence"}</b> · <a href={e.url} target="_blank" rel="noreferrer">{e.url}</a><p>{e.excerpt}</p></div>):<p className="vs">No conclusive role evidence was extracted.</p>}
    <h3>Crawled sources</h3>
    {loading?<p className="vs">Loading source evidence…</p>:pages.length?pages.map((p,i)=><details key={i}><summary>{p.external?"External · ":"Own · "}{p.url}</summary><small>{p.error?FAILURE_CATEGORIES[p.errorCategory]||"Request failed":p.text?.trim()?"Page read":"No readable text"}{p.httpStatus?" · HTTP "+p.httpStatus:""} · {p.fetchedAt}</small><p className="screen-excerpt">{p.error||p.text}</p></details>):<p className="vs">No stored source pages.</p>}
    {row.status==="done"&&<div className="screen-form"><h3>Review classification</h3><label>Decision<select value={classification} onChange={e=>setClassification(e.target.value)}><option value="true">Verified organiser</option><option value="false">Not an organiser</option><option value="null">Needs review</option></select></label><label>Reason<textarea placeholder="Explain the evidence behind your decision" value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="bar"><button className="btn" disabled={saving} onClick={()=>review("reclassify")}>Re-evaluate stored pages</button><button className="btn pri" disabled={saving||!reason.trim()} onClick={()=>review("review")}>Save review</button></div></div>}
    {error&&<p role="alert">{error}</p>}
  </aside></div>;
}

function ExportControl({id,view}){
  const [kind,setKind]=useState(view==="sales"?"qualified_leads":view==="review"?"unverified":view==="events"?"event_leads":"all"),[format,setFormat]=useState("csv");
  return <div className="focus-export">
    <label><span>Export</span><select aria-label="Export results" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">All results</option><option value="qualified_leads">Verified and keyword-qualified leads</option><option value="organizers">Confirmed organisers only</option><option value="keyword_leads">Keyword-qualified only</option><option value="unverified">Needs review</option><option value="failed">Failed websites</option><option value="event_leads">Discovered events (one event per row)</option></select></label>
    <label><span>Format</span><select value={format} onChange={e=>setFormat(e.target.value)}><option value="csv">CSV</option><option value="xlsx">Excel</option></select></label>
    <a className="btn" href={"/api/jobs?"+new URLSearchParams({id,export:kind,format})}>Download</a>
  </div>;
}

export default function Jobs(){
  const [workerReview,setWorkerReview]=useState(false);
  const [catalogEvidence,setCatalogEvidence]=useState(null),[catalogError,setCatalogError]=useState("");
  const [jobs,setJobs]=useState([]),[id,setId]=useState(""),[detail,setDetail]=useState(null),[view,setView]=useState("jobs"),[aiAvailable,setAiAvailable]=useState(false),[initial,setInitial]=useState(null),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0),[loadedQuery,setLoadedQuery]=useState("");
  const [filters,setFilters]=useState(FILTERS),[page,setPage]=useState(0),[evidence,setEvidence]=useState(null),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
  const refresh=useCallback(()=>setRevision(x=>x+1),[]);
  const closeEvidence=useCallback(()=>setEvidence(null),[]);
  const queryKey=useMemo(()=>new URLSearchParams({id,view,resultPage:String(page),...Object.fromEntries(Object.entries(filters).map(([k,v])=>[k,String(v)]))}).toString(),[id,view,page,filters]);
  useEffect(()=>{
    if(id||view!=="jobs")return;
    let active=true,fetching=false;
    const controller=new AbortController();
    async function load(){
      if(fetching||document.hidden)return;
      fetching=true;
      try{
        const data=await api("/api/jobs",{signal:controller.signal});
        if(active){setWorkerReview(Boolean(data.workerReview));setJobs(data.jobs||[]);setAiAvailable(Boolean(data.aiConfigured));setLoading(false);}
      }catch(e){if(active&&e.name!=="AbortError"){setMsg(e.message);setLoading(false);}}finally{fetching=false;}
    }
    load();const interval=setInterval(load,5000);
    return()=>{active=false;controller.abort();clearInterval(interval);};
  },[id,revision,view]);
  useEffect(()=>{
    if(!id)return;
    let active=true,fetching=false,complete=false,lastLoaded=0;
    const controller=new AbortController();
    async function load(){
      if(fetching||document.hidden||(complete&&Date.now()-lastLoaded<20000))return;
      fetching=true;
      try{
        const data=await api("/api/jobs?"+queryKey,{signal:controller.signal});
        if(active){setDetail(data);setLoadedQuery(queryKey);complete=!data.counts?.waiting;lastLoaded=Date.now();}
      }catch(e){if(active&&e.name!=="AbortError")setMsg(e.message);}finally{fetching=false;}
    }
    const delay=setTimeout(load,150);const interval=setInterval(load,4000);
    return()=>{active=false;clearTimeout(delay);controller.abort();clearInterval(interval);};
  },[id,queryKey,revision]);

  const changeFilter=(key,value)=>{setFilters(f=>({...f,[key]:value,...(key==="failure"&&value?{category:"FAILED"}:key==="category"&&value!=="FAILED"?{failure:""}:{})}));setPage(0);};
  const changeView=tab=>{setView(tab);setFilters(FILTERS);setPage(0);setEvidence(null);};
  const select=jobId=>{setId(jobId);setDetail(null);changeView("results");};
  const create=(prefill=null)=>{setId("");setDetail(null);setInitial(prefill);changeView("new");setMsg("");};
  const back=()=>{setId("");setDetail(null);changeView("jobs");setMsg("");setCatalogEvidence(null);};
  const closeCatalogEvidence=useCallback(()=>setCatalogEvidence(null),[]);
  async function updateCatalogStage(jobId,url,value){try{setCatalogError("");await post({action:"stage",id:jobId,url,stage:value});refresh();}catch(e){setCatalogError(e.message);}}
  async function openCatalogEvidence(jobId,url){try{setCatalogError("");const data=await api("/api/jobs?"+new URLSearchParams({id:jobId,task:url}));setCatalogEvidence(data);}catch(e){setCatalogError(e.message);}}
  const ready=loadedQuery===queryKey;
  const results=ready?(detail?.rows||EMPTY):EMPTY;
  const totalMatching=ready?Number(detail?.totalMatching||0):0;
  const pageCount=Math.max(1,Math.ceil(totalMatching/PAGE_SIZE)),currentPage=ready?Number(detail?.page||0):page;
  const processed=jobs.reduce((n,j)=>n+(j.counts?.organizer||0)+(j.counts?.notOrganizer||0)+(j.counts?.unverified||0)+(j.counts?.failed||0),0);
  async function action(a){
    if(a==="cancel"&&!confirm("Cancel remaining tasks? Completed results will stay available."))return;
    setBusy(true);try{const result=await post({action:a,id});refresh();setMsg(a==="start"?(result.dispatch?.skipped?"A scan is already running. Please wait.":"Hosted scan requested."):"Job updated.");}catch(e){setMsg(e.message);}finally{setBusy(false);}
  }
  async function stage(row,value){try{await post({action:"stage",id,url:row.url,stage:value});refresh();}catch(e){setMsg(e.message);}}
  async function retry(kind){
    setBusy(true);
    try{
      const {urls}=await api("/api/jobs?"+new URLSearchParams({id,retry:kind,failure:kind==="FAILED"?filters.failure:""}));
      if(!urls.length)return;
      create({name:detail.job.name+(kind==="FAILED"?" — retry failed":" — deeper review"),urls,depth:kind==="NULL"?Math.min(3,Number(detail.job.depth)+1):Number(detail.job.depth),mode:detail.job.mode,conditions:detail.job.conditions,fields:detail.job.fields});
    }catch(e){setMsg(e.message);}finally{setBusy(false);}
  }

  if(view==="catalog")return <>{catalogError&&<p role="alert">{catalogError}</p>}<LeadDirectory revision={revision} onBack={back} onOpenJob={select} onEvidence={openCatalogEvidence} onStage={updateCatalogStage}/>{catalogEvidence&&<Evidence key={catalogEvidence.job.id+catalogEvidence.row.url} id={catalogEvidence.job.id} row={catalogEvidence.row} job={catalogEvidence.job} workerReview={catalogEvidence.workerReview} onClose={closeCatalogEvidence} onReview={()=>{closeCatalogEvidence();refresh();}} onRescan={next=>{closeCatalogEvidence();select(next);refresh();}}/>}</>;
  if(view==="new")return <Input key={initial?.name||"new"} initial={initial} aiAvailable={aiAvailable} onCancel={back} onCreate={(jobId,message)=>{select(jobId);setMsg(message);refresh();}}/>;
  if(view==="jobs")return <div className="screen-app">
    <div className="screen-toolbar focus-heading"><div><h1>Screening jobs</h1><p className="vs">Upload websites, check organiser evidence, then export verified leads.</p></div><div className="bar"><button className="btn" onClick={()=>{setId("");changeView("catalog");}}>Lead directory</button><button className="btn pri" onClick={()=>create()}>New job</button></div></div>
    {msg&&<p className="focus-notice" role="status">{msg}</p>}
    <div className="screen-kpis focus-summary">{[["Website scans processed",processed],["Confirmed organisers",sum(jobs,"organizer")],["Keyword-qualified only",jobs.reduce((n,j)=>n+(j.metrics?.keywordOnly||0),0)],["Needs review",sum(jobs,"unverified")],["Upcoming events",jobs.reduce((n,j)=>n+(j.metrics?.upcoming||0),0)]].map(([name,value])=><div key={name} className="card screen-metric"><span>{name}</span><strong>{number(value)}</strong></div>)}</div>
    <section className="card screen-panel">
      <div className="screen-toolbar"><h2>All jobs</h2><span className="vs">{number(jobs.length)} jobs</span></div>
      {loading?<p className="vs">Loading screening jobs…</p>:jobs.length?jobs.map(j=><button className="screen-job focus-job" data-job-id={j.id} key={j.id} onClick={()=>select(j.id)}><span><b>{j.name}</b><small>Depth {j.depth} · {j.total} websites</small></span><span className="screen-progress"><progress aria-label="Job progress" max={j.total||1} value={j.total-(j.counts?.waiting||0)}/><small>{j.total-(j.counts?.waiting||0)} of {j.total} processed</small></span><span><b>{j.counts?.organizer||0}</b><small>Confirmed organisers</small></span><JobStatus state={j.state}/><span className="focus-arrow" aria-hidden="true">→</span></button>):<div className="focus-empty"><h3>No screening jobs yet</h3><p className="vs">Start with a website list to find relevant organisers.</p><button className="btn pri" onClick={()=>create()}>Create first job</button></div>}
    </section>
  </div>;

  if(!detail)return <div className="screen-app"><button className="btn" onClick={back}>Back to jobs</button><p role="status">{msg||"Loading job results…"}</p></div>;
  const allowed=filterCategories(view);
  return <div className="screen-app">
    <button className="btn focus-back" onClick={back}>← All jobs</button>
    <div className="screen-toolbar focus-heading"><div><h1>{detail.job.name}</h1><div className="focus-job-meta"><JobStatus state={detail.state}/><span>{detail.job.total} websites · Depth {detail.job.depth}</span></div></div><div className="bar"><button className="btn" onClick={()=>{setId("");changeView("catalog");}}>Lead directory</button><button className="btn pri" onClick={()=>create()}>New job</button></div></div>
    {msg&&<p className="focus-notice" role="status">{msg}</p>}
    <section className="card screen-panel focus-progress-panel">
      {detail.state==="queued"&&<details><summary>Waiting for a worker to pick up websites</summary><p>No active task lease has been detected yet. {detail.worker?.externalWorker?"The separate worker must pick up the job. ":""}If it stays queued, use the hosted scan workflow with job ID <code>{id}</code>.</p>{detail.worker?.canDispatch?<button className="btn" disabled={busy} onClick={()=>action("start")}>Request hosted worker</button>:<a href="https://github.com/sagar-grv/warpbay-organisers/actions/workflows/scan.yml" target="_blank" rel="noreferrer">Open operator scan workflow</a>}</details>}
      <progress className="screen-wide" aria-label="Screening progress" max={detail.job.total||1} value={detail.job.total-detail.counts.waiting}/>
      <div className="screen-toolbar"><span className="vs">{number(detail.job.total-detail.counts.waiting)} of {number(detail.job.total)} processed or cancelled · {number(detail.counts.waiting)} remaining</span>{!detail.legacy&&detail.counts.waiting>0&&<div className="bar">{detail.state==="paused"?<button className="btn" disabled={busy} onClick={()=>action("resume")}>Resume</button>:<button className="btn" disabled={busy} onClick={()=>action("pause")}>Pause</button>}<button className="btn" disabled={busy} onClick={()=>action("cancel")}>Cancel</button></div>}</div>
      <div className="screen-kpis focus-summary">{[["Confirmed organisers",detail.counts.organizer],["Keyword-qualified only",detail.metrics?.keywordOnly||0],["Not organisers",detail.counts.notOrganizer],["Needs review",detail.counts.unverified],["Failed",detail.counts.failed]].map(([name,value])=><div key={name} className="screen-metric"><span>{name}</span><strong>{number(value)}</strong></div>)}</div>
      <details className="focus-advanced"><summary>Processing details</summary><div className="focus-detail-metrics"><span>Upcoming events <b>{number(detail.metrics?.upcoming)}</b></span><span>AI calls <b>{number(detail.metrics?.aiCalls)}</b></span><span>AI tokens <b>{number((detail.metrics?.inputTokens||0)+(detail.metrics?.outputTokens||0))}</b></span><span>Estimated AI cost <b>{detail.metrics?.costUsd==null?"—":"$"+detail.metrics.costUsd.toFixed(4)}</b></span></div></details>
    </section>
    <div className="focus-tabbar" aria-label="Job results views">{[["results","All results",detail.job.total],["review","Review",detail.counts.unverified+detail.counts.failed],["events","Event leads",detail.metrics?.discoveredSites||0],["sales","Verified leads",detail.metrics?.verifiedLeads??detail.counts.organizer]].map(([tab,title,count])=><button className={view===tab?"active":""} aria-label={title+" "+count} aria-pressed={view===tab} key={tab} onClick={()=>changeView(tab)}>{title} <small>{number(count)}</small></button>)}</div>
    <section className="card screen-panel focus-result-panel">
      <div className="screen-toolbar"><div><h2>{view==="sales"?"Verified leads: confirmed or keyword-qualified":view==="review"?"Review queue":view==="events"?"Discovered event leads":"Job results"}</h2><span className="vs">{ready?number(totalMatching)+" matching websites":"Loading results…"}</span></div><ExportControl key={view} id={id} view={view}/></div>
      {view==="sales"&&<p className="focus-notice">Confirmed organisers are backed by ownership evidence. Keyword-qualified leads match the requested event phrases; review ownership before outreach.</p>}
      {view==="events"&&<p className="focus-notice">Event leads are separate from verified organiser sales leads. Check the event source and ownership before outreach. Export one row per discovered event.</p>}
      {view==="review"&&<div className="focus-notice focus-review-actions"><span>Ranked by evidence-based review priority, not classification confidence. Open View to check sources. {workerReview?"Choose Rescan with AI review for an undecided site. ":""}Retry failed sites separately.</span><div className="bar">{detail.counts.unverified>0&&Number(detail.job.depth)<3&&<button className="btn" disabled={busy} onClick={()=>retry("NULL")}>Screen unverified at next depth</button>}{detail.counts.failed>0&&<button className="btn" disabled={busy} onClick={()=>retry("FAILED")}>{filters.failure?"Retry matching failures":"Retry failed websites"}</button>}</div></div>}
      <div className="screen-filters focus-filters"><input aria-label="Search company or website" placeholder={view==="events"?"Search event, company or website":"Search company or website"} value={filters.search} onChange={e=>changeFilter("search",e.target.value)}/>{allowed.length>1&&<select aria-label="Classification" value={filters.category} onChange={e=>changeFilter("category",e.target.value)}>{allowed.map(c=><option key={c} value={c}>{STATUS[c]||c}</option>)}</select>}{view==="review"&&<select aria-label="Failure reason" value={filters.failure} onChange={e=>changeFilter("failure",e.target.value)}><option value="">All failure reasons</option>{Object.entries(FAILURE_CATEGORIES).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select>}{view==="sales"&&filters.category!=="KEYWORD"&&<select aria-label="Sales stage filter" value={filters.stage} onChange={e=>changeFilter("stage",e.target.value)}><option value="">All sales stages</option>{STAGES.map(stage=><option key={stage}>{stage}</option>)}</select>}<label><input type="checkbox" checked={filters.contacts} onChange={e=>changeFilter("contacts",e.target.checked)}/> With contact</label><label><input type="checkbox" checked={filters.upcoming} onChange={e=>changeFilter("upcoming",e.target.checked)}/> Upcoming events</label><button className="btn" onClick={()=>{setFilters(FILTERS);setPage(0);}}>Reset</button></div>
      <details className="focus-advanced focus-filter-details"><summary>More filters</summary><div className="screen-filters"><input aria-label="Location" placeholder="Office or event location" value={filters.geo} onChange={e=>changeFilter("geo",e.target.value)}/><input aria-label="Event category" placeholder="Event category" value={filters.event} onChange={e=>changeFilter("event",e.target.value)}/><input type="number" min="0" max="100" aria-label="Minimum ICP score" placeholder="Min ICP score" value={filters.minScore} onChange={e=>changeFilter("minScore",e.target.value)}/><input type="number" min="0" max="100" aria-label="Minimum confidence" placeholder="Min confidence" value={filters.minConfidence} onChange={e=>changeFilter("minConfidence",e.target.value)}/></div></details>
      <div className="screen-table-scroll"><table className="screen-table focus-results"><thead><tr>{["Company / website","Classification","Business contact",view==="events"?"Discovered event & location":"Upcoming event & location",view==="review"?"Review priority":"ICP",view==="sales"?"Stage and next action":"Reason","Evidence"].map(t=><th scope="col" key={t}>{t}</th>)}</tr></thead><tbody>{results.map(row=><tr key={row.url}><td><b>{row.r?.fields?.company||row.r?.fields?.organiser||row.url}</b><small><a href={row.url} target="_blank" rel="noreferrer">{row.url}</a></small></td><td><Status row={row}/></td><td>{row.r?.fields?.email||"—"}<small>{row.r?.fields?.phone}</small></td><td><ResultEventCell row={row} view={view}/></td><td>{view==="review"?<ReviewPriorityCell row={row}/>:<>{row.r?.score??"—"}<small>Confidence {row.r?.confidence??"—"}</small></>}</td><td>{view==="sales"&&label(row)==="TRUE"?<><select aria-label={"Sales stage for "+row.url} value={row.r?.stage||"New"} onChange={e=>stage(row,e.target.value)}>{STAGES.map(t=><option key={t}>{t}</option>)}</select><small>{row.r?.fields?.email||row.r?.fields?.phone?"Review business contact and prepare outreach":"Find an organiser contact before outreach"}</small><small>{row.r?.upcomingEvents?.length?"Explore registration and matchmaking fit":"Confirm upcoming event fit"}</small></>:view==="sales"&&keywordMatched(row)?<><b>Review ownership before outreach</b><small>{row.r.keywordQualification.matches.map(m=>m.keyword).join(", ")}</small></>:row.r?.reason||row.error||({running:"Scanning",retry:"Waiting to retry",cancelled:"Cancelled"}[row.status]||"Waiting for worker")}</td><td><button className="btn" onClick={()=>setEvidence(row)}>{workerReview&&row.status==="done"&&row.r?.organizer==null?"View · AI review":"View"}</button></td></tr>)}</tbody></table></div>
      {!ready&&<div className="focus-empty"><p role="status" className="vs">Loading matching results…</p></div>}{ready&&results.length===0&&<div className="focus-empty"><p className="vs">{view==="review"?"No unresolved or failed websites match.":view==="sales"?"Confirmed organisers and keyword-qualified websites appear here after screening.":view==="events"?"No source-backed event leads match this filter.":"No matching results."}</p></div>}
      {ready&&pageCount>1&&<div className="screen-toolbar focus-pagination"><button className="btn" disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage+1} of {pageCount}</span><button className="btn" disabled={currentPage+1>=pageCount} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
    </section>
    {evidence&&<Evidence key={id+evidence.url} id={id} row={evidence} workerReview={workerReview} job={detail.job} onRescan={next=>{select(next);setMsg("Single-site scan saved. Original results preserved.");refresh();}} onClose={closeEvidence} onReview={()=>{setEvidence(null);refresh();}}/>}
  </div>;
}
