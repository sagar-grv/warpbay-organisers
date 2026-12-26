"use client";
import {useMemo,useState} from "react";

const n=v=>Number(v||0).toLocaleString();
const count=v=>{const value=Number(v);return Number.isFinite(value)?Math.max(0,value):0;};
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"—":new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short"}).format(d);};
function ringGradient(outcomes,total){if(!total)return "var(--soft)";const only=outcomes.filter(o=>o.count>0);if(only.length===1)return "var(--"+only[0].tone+")";let angle=0;const stops=[];for(const o of outcomes){if(!o.count)continue;const start=angle;angle+=o.count/total*100;stops.push("var(--"+o.tone+") "+start+"% "+Math.min(100,angle)+"%");}return "conic-gradient("+stops.join(",")+")";}
const GROUPS=[["organizer","Confirmed","confirmed"],["unverified","Needs review","review"],["notOrganizer","Not organiser","excluded"],["failed","Failed","failed"]];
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
  <div className="capacity-note"><ResearchIcon name="info" size={15}/><span>{resource.canScan?"Daily resets at 00:00 UTC; monthly on the first.":"Queued sites are retained. Use Refresh to check capacity."}</span></div>
 </section>
}
export default function JobOverview({jobs,meta,resource,loading,message,error,canScan,onCreate,onRefresh,onSelect,onCatalog,onPage,JobStatus}){
 const [search,setSearch]=useState(""),[status,setStatus]=useState("all");
 const shown=useMemo(()=>jobs.filter(j=>(status==="all"||j.state===status)&&(!search.trim()||j.name.toLowerCase().includes(search.trim().toLowerCase()))),[jobs,search,status]);
 const outcome=GROUPS.map(([key,title,tone])=>({key,title,tone,count:jobs.reduce((sum,j)=>sum+count(j.counts?.[key]),0)}));
 const total=outcome.reduce((sum,o)=>sum+o.count,0);
 const keyword=jobs.reduce((sum,j)=>sum+count(j.metrics?.keywordOnly),0),events=jobs.reduce((sum,j)=>sum+count(j.metrics?.upcoming),0);
 const active=jobs.filter(j=>["running","queued"].includes(j.state)).length;
 const pages=Math.max(1,Math.ceil(meta.total/meta.pageSize));
 return <div className="screen-app operations">
  <header className="workbench-heading">
   <div><div className="eyebrow">Lead intelligence / Research</div><h1>Screening jobs</h1><p>Monitor every screening batch and take action on qualified results.</p></div>
   <div className="heading-actions"><button className="btn util-button" onClick={onRefresh}><ResearchIcon name="refresh"/>Refresh</button>{canScan&&<button className="btn pri" onClick={onCreate}><ResearchIcon name="plus"/>New job</button>}</div>
  </header>
  {error&&<p className="focus-notice" role="alert">{error} <button className="btn" onClick={onRefresh}>Retry loading jobs</button></p>}
  {message&&<p className="focus-notice" role="status">{message}</p>}
  <div className="overview-composition">
   <section className="outcomes-panel studio-outcomes" aria-label="Screening outcomes for current job page">
    <div className="studio-ring" style={{background:ringGradient(outcome,total)}} role="img" aria-label={loading?"Loading screening outcomes":outcome.map(o=>o.title+": "+n(o.count)).join(", ")}>
      <div className="outcome-metric"><strong className="metric-value">{loading?"—":n(total)}</strong><span>processed</span></div>
    </div>
    <div className="studio-breakdown">
      <div className="section-title"><div><h2>Screening outcomes</h2><p>Current job page · {loading?"Loading":n(jobs.length)+(jobs.length===1?" job":" jobs")}</p></div></div>
      <div className="outcome-legend">{outcome.map(o=><div className="legend-item" key={o.key} title={total?Math.round(o.count/total*100)+"% of processed":undefined}><span className={"legend-dot tone-"+o.tone}/><div><span>{o.title}</span><strong>{loading?"—":n(o.count)}</strong></div></div>)}</div>
    </div>
   </section>
   <Capacity resource={resource}/>
  </div>
  <section className="queue-panel">
   <div className="queue-heading"><div><h2>Job queue <span className="count-label">{n(meta.total)}</span></h2><p>Active jobs update automatically. Use Refresh to check an idle queue.</p></div><span className="studio-page">Page {meta.page+1} of {pages}</span></div>
   <div className="queue-filters"><label className="queue-search"><ResearchIcon name="search"/><input aria-label="Search jobs on this page" placeholder="Search jobs on this page" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Filter jobs on this page" value={status} onChange={e=>setStatus(e.target.value)}>{STATES.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>{(search||status!=="all")&&<button className="text-action" onClick={()=>{setSearch("");setStatus("all");}}>Clear filters</button>}<span className="queue-filter-count">{n(shown.length)} {shown.length===1?"job":"jobs"}</span></div>
   <div className="queue-table">
    <div className="queue-table-head" aria-hidden="true"><span>Batch</span><span>Created</span><span>Progress</span><span>Confirmed</span><span>Status</span><span/></div>
    {loading?<div className="queue-skeleton" role="status"><span className="visually-hidden">Loading screening jobs</span>{[0,1,2].map(i=><div className="skeleton-row" aria-hidden="true" key={i}><span className="skeleton-icon"/><span className="skeleton-title"/><span className="skeleton-track"/><span className="skeleton-status"/></div>)}</div>:shown.length?shown.map(j=><button className="queue-row" data-job-id={j.id} key={j.id} onClick={()=>onSelect(j.id)}>
     <span className="queue-name"><span className="queue-icon"><ResearchIcon name="batch"/></span><span><b>{j.name}</b><small>Depth {j.depth} · {n(j.total)} websites</small></span></span>
     <span className="queue-created" title={String(j.at||"")}>{date(j.at)}</span><span className="queue-progress"><span><b>{n(j.total-(j.counts?.waiting||0))}</b> / {n(j.total)}</span><progress aria-label="Job progress" max={j.total||1} value={j.total-(j.counts?.waiting||0)}/></span>
     <span className="queue-confirmed"><b>{n(j.counts?.organizer)}</b></span><JobStatus state={j.state}/><span className="queue-arrow"><ResearchIcon name="arrow"/></span>
    </button>):error&&!jobs.length?<p className="queue-empty">Job list unavailable. Retry to load your screening history.</p>:<div className="queue-empty">
      <span className="queue-empty-icon"><ResearchIcon name="batch" size={26}/></span><h3>{jobs.length?"No jobs match your filters":"No screening jobs yet"}</h3><p>{jobs.length?"Try a different search or status.":"Start with a list of event websites. The crawler checks each site, then you can review source evidence and export qualified leads."}</p>
      {jobs.length?<button className="btn" onClick={()=>{setSearch("");setStatus("all");}}>Clear filters</button>:canScan?<button className="btn pri" onClick={onCreate}><ResearchIcon name="plus"/>Create first job</button>:<span className="muted">Ask an operator to start the first scan.</span>}
      {!jobs.length&&<div className="empty-process"><span><b>1</b> Import websites</span><ResearchIcon name="arrow" size={14}/><span><b>2</b> Screen & review</span><ResearchIcon name="arrow" size={14}/><span><b>3</b> Export leads</span></div>}
    </div>}
   </div>
   <footer className="queue-footer studio-footer">
    <div className="studio-footer-metrics"><span>{n(jobs.length)} {jobs.length===1?"job":"jobs"} · {n(active)} active</span><span><i className="signal-mark"/> {n(keyword)} keyword-qualified only</span><span>{n(events)} upcoming events</span></div>
    <div className="studio-footer-actions">{pages>1&&<div className="studio-pagination"><button className="btn" disabled={meta.page===0} onClick={()=>onPage(meta.page-1)}>Previous jobs</button><span>{meta.page+1} / {pages}</span><button className="btn" disabled={meta.page+1>=pages} onClick={()=>onPage(meta.page+1)}>Next jobs</button></div>}<button className="text-action" onClick={onCatalog}>Open lead directory <ResearchIcon name="arrow" size={16}/></button></div>
   </footer>
  </section>
 </div>
}
