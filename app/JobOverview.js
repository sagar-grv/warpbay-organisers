"use client";
import {useMemo,useState} from "react";

const n=v=>Number(v||0).toLocaleString();
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"—":new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short",year:"numeric"}).format(d);};
const GROUPS=[["organizer","Confirmed","confirmed"],["unverified","Needs review","review"],["notOrganizer","Not an organiser","excluded"],["failed","Failed","failed"]];
const STATES=[["all","All statuses"],["queued","Waiting"],["running","Screening"],["paused","Paused"],["complete","Complete"],["complete with errors","With failures"],["cancelled","Cancelled"]];
export function ResearchIcon({name,size=18}){
 const paths={
  plus:<path d="M12 5v14M5 12h14"/>,
  search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  refresh:<><path d="M20 10a8 8 0 0 0-14-5L3 8m0-5v5h5m-4 6a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></>,
  batch:<><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/></>,
  arrow:<path d="m9 6 6 6-6 6"/>,
  upload:<><path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></>,
  check:<path d="m5 12 4 4 10-10"/>,
  info:<><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/></>,
  directory:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M9 9v11m6-11v11"/></>,
 };
 return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Capacity({resource}){
 if(!resource)return <section className="capacity-panel"><h2>Processing capacity</h2><p className="muted">Usage will appear when the workspace connects.</p></section>;
 const meters=[["Daily attempts",resource.usage?.dailyAttempts,resource.policy?.dailyAttempts],["Monthly attempts",resource.usage?.monthlyAttempts,resource.policy?.monthlyAttempts]];
 return <section className="capacity-panel" aria-label="Processing capacity">
  <div className="section-title"><h2>Processing capacity</h2><span className={"live-label "+(resource.canScan?"good":"warning")}><i/>{resource.canScan?"Available":"Paused"}</span></div>
  <div className="capacity-primary"><strong className="metric-value">{n(Math.max(0,(meters[0][2]||0)-(meters[0][1]||0)))}</strong><span>attempts remaining today</span></div>
  {meters.map(([label,used,limit])=><div className="capacity-meter" key={label}><div><span>{label}</span><b>{n(used)} <small>/ {n(limit)}</small></b></div><progress aria-label={label+" usage"} max={limit||1} value={used||0}/></div>)}
  <div className="capacity-note"><ResearchIcon name="info" size={15}/><span>{resource.canScan?"Shared free-resource budget. Resets at midnight UTC.":"Queued sites are retained until resource limits permit processing."}</span></div>
 </section>
}
export default function JobOverview({jobs,meta,resource,loading,message,canScan,onCreate,onRefresh,onSelect,onCatalog,onPage,JobStatus}){
 const [search,setSearch]=useState(""),[status,setStatus]=useState("all");
 const shown=useMemo(()=>jobs.filter(j=>(status==="all"||j.state===status)&&(!search.trim()||j.name.toLowerCase().includes(search.trim().toLowerCase()))),[jobs,search,status]);
 const outcome=GROUPS.map(([key,title,tone])=>({key,title,tone,count:jobs.reduce((sum,j)=>sum+(j.counts?.[key]||0),0)}));
 const total=outcome.reduce((sum,o)=>sum+o.count,0);
 const keyword=jobs.reduce((sum,j)=>sum+(j.metrics?.keywordOnly||0),0),events=jobs.reduce((sum,j)=>sum+(j.metrics?.upcoming||0),0);
 const active=jobs.filter(j=>["running","queued"].includes(j.state)).length;
 const pages=Math.max(1,Math.ceil(meta.total/meta.pageSize));
 return <div className="screen-app operations">
  <header className="workbench-heading">
   <div><div className="eyebrow">Research workspace</div><h1>Screening jobs</h1><p>Qualify event organisers, validate sources and build your lead pipeline.</p></div>
   <div className="heading-actions"><button className="btn util-button" onClick={onRefresh}><ResearchIcon name="refresh"/>Refresh</button>{canScan&&<button className="btn pri" onClick={onCreate}><ResearchIcon name="plus"/>New job</button>}</div>
  </header>
  {message&&<p className="focus-notice" role="status">{message}</p>}
  <div className="overview-composition">
   <section className="outcomes-panel" aria-label="Screening outcomes for current job page">
    <div className="section-title"><div><h2>Screening outcomes</h2><p>Current job page · matched classifications</p></div><span className="plain-label">{loading?"Loading":n(meta.total)+(meta.total===1?" job":" jobs")}</span></div>
    <div className="outcome-metric"><strong className="metric-value">{loading?"—":n(total)}</strong><span>websites processed</span><span className="metric-separator"/><span className="active-jobs"><i className={active?"active":"idle"}/>{loading?"—":n(active)} active jobs on page</span></div>
    <div className={"outcome-bar"+(loading?" is-loading":"")} aria-hidden="true">{total>0?outcome.map(o=>o.count>0&&<span key={o.key} className={"tone-"+o.tone} style={{width:(o.count/total*100)+"%"}}/>):<span className="tone-empty" style={{width:"100%"}}/>}</div>
    <div className="outcome-legend">{outcome.map(o=><div className="legend-item" key={o.key}><span className={"legend-dot tone-"+o.tone}/><div><span>{o.title}</span><strong>{loading?"—":n(o.count)}</strong><small>{total?Math.round(o.count/total*100)+"% of processed":"No results"}</small></div></div>)}</div>
    <div className="outcome-foot"><div><span className="signal-mark"/><b>{loading?"—":n(keyword)}</b> Keyword-qualified only</div><div><ResearchIcon name="directory" size={16}/><b>{loading?"—":n(events)}</b> Upcoming events</div><button className="text-action" onClick={onCatalog}>Open directory <ResearchIcon name="arrow" size={16}/></button></div>
   </section>
   <Capacity resource={resource}/>
  </div>
  <section className="queue-panel">
   <div className="queue-heading"><div><h2>Job queue <span className="count-label">{n(meta.total)}</span></h2><p>Open a job to review its results, status and evidence.</p></div><span className="plain-label">Page {meta.page+1} of {pages}</span></div>
   <div className="queue-filters"><label className="queue-search"><ResearchIcon name="search"/><input aria-label="Search jobs on this page" placeholder="Search jobs on this page" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Filter jobs on this page" value={status} onChange={e=>setStatus(e.target.value)}>{STATES.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>{(search||status!=="all")&&<button className="text-action" onClick={()=>{setSearch("");setStatus("all");}}>Clear filters</button>}<span className="queue-filter-count">{n(shown.length)} shown</span></div>
   <div className="queue-table">
    <div className="queue-table-head" aria-hidden="true"><span>Job name / depth</span><span>Created</span><span>Progress</span><span>Confirmed</span><span>Status</span><span/></div>
    {loading?<div className="queue-skeleton" role="status"><span className="visually-hidden">Loading screening jobs</span>{[0,1,2].map(i=><div className="skeleton-row" aria-hidden="true" key={i}><span className="skeleton-icon"/><span className="skeleton-title"/><span className="skeleton-track"/><span className="skeleton-status"/></div>)}</div>:shown.length?shown.map(j=><button className="queue-row" data-job-id={j.id} key={j.id} onClick={()=>onSelect(j.id)}>
     <span className="queue-name"><span className="queue-icon"><ResearchIcon name="batch"/></span><span><b>{j.name}</b><small>Depth {j.depth} · {n(j.total)} websites</small></span></span>
     <span className="queue-created">{date(j.at)}</span><span className="queue-progress"><span><b>{n(j.total-(j.counts?.waiting||0))}</b> / {n(j.total)}</span><progress aria-label="Job progress" max={j.total||1} value={j.total-(j.counts?.waiting||0)}/></span>
     <span className="queue-confirmed"><b>{n(j.counts?.organizer)}</b><small>organisers</small></span><JobStatus state={j.state}/><span className="queue-arrow"><ResearchIcon name="arrow"/></span>
    </button>):<div className="queue-empty">
      <span className="queue-empty-icon"><ResearchIcon name="batch" size={26}/></span><h3>{jobs.length?"No jobs match your filters":"No screening jobs yet"}</h3><p>{jobs.length?"Try a different search or status.":"Start with a list of event websites. The crawler checks each site, then you can review source evidence and export qualified leads."}</p>
      {jobs.length?<button className="btn" onClick={()=>{setSearch("");setStatus("all");}}>Clear filters</button>:canScan?<button className="btn pri" onClick={onCreate}><ResearchIcon name="plus"/>Create first job</button>:<span className="muted">Ask an operator to start the first scan.</span>}
      {!jobs.length&&<div className="empty-process"><span><b>1</b> Import websites</span><ResearchIcon name="arrow" size={14}/><span><b>2</b> Screen & review</span><ResearchIcon name="arrow" size={14}/><span><b>3</b> Export leads</span></div>}
    </div>}
   </div>
   <footer className="queue-footer"><span>{n(shown.length)} of {n(jobs.length)} jobs on this page · {n(meta.total)} total</span><div><button className="btn" disabled={meta.page===0} onClick={()=>onPage(meta.page-1)}>Previous jobs</button><span>{meta.page+1} / {pages}</span><button className="btn" disabled={meta.page+1>=pages} onClick={()=>onPage(meta.page+1)}>Next jobs</button></div></footer>
  </section>
 </div>
}
