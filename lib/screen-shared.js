// Shared upload normalization and labels. Deduplicate by website origin (homepage workflow).
export const MAX_URLS=10000;
export function normalize(list) {
  const seen=new Set(),urls=[];let bad=0,dup=0;
  for(let raw of list) {
    raw=String(raw||"").trim();
    try {
      if(!raw || /\s/.test(raw))throw new Error();
      if(!/^https?:\/\//i.test(raw)) {if(raw.includes("://"))throw new Error();raw="https://"+raw;}
      const u=new URL(raw), host=u.hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,"");
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port||!host.includes(".")||/^\d+(?:\.\d+){3}$/.test(host)||/\.(?:local|internal|localhost)$/.test(host))throw new Error();
      if(seen.has(host)){dup++;continue;}
      seen.add(host);urls.push(u.origin+"/");
    }catch{bad++;}
  }
  return {urls,bad,dup};
}
export const MODES=["rules","hybrid","ai"];
export const FIELDS=[["company","Company"],["organiser","Organiser name"],["website","Website"],["meta_title","Meta title"],["meta_description","Meta description"],["description","Company description"],["email","Business email"],["phone","Business phone"],["address","Office address"],["country","Country"],["state","State"],["city","City"],["event_category","Event categories"],["events","Upcoming events"],["event","First upcoming event"],["event_date","Event date"],["event_venue","Event venue"],["event_website","Event website"],["domain_match","Domain match"]];
export const label=r=>r.status==="done"?(r.r?.organizer===true?"TRUE":r.r?.organizer===false?"FALSE":"NULL"):r.status==="failed"?"FAILED":r.status.toUpperCase();
export function summarize(job,rows) {
  const counts={organizer:0,notOrganizer:0,unverified:0,failed:0,waiting:0,cancelled:0};
  let duration=0,aiCalls=0,upcoming=0,inputTokens=0,outputTokens=0,aiEvaluated=0;
  for(const row of rows) {
    const l=label(row);
    counts[({TRUE:"organizer",FALSE:"notOrganizer",NULL:"unverified",FAILED:"failed",CANCELLED:"cancelled"})[l] || "waiting"]++;
    if(row.r){duration+=row.r.durationMs||0;aiCalls+=row.r.ai?.calls||0;inputTokens+=row.r.ai?.inputTokens||0;outputTokens+=row.r.ai?.outputTokens||0;aiEvaluated+=row.r.ai?.calls?1:0;upcoming+=row.r.upcomingEvents?.length||0;}
  }
  const state=job.state==="cancelled"?"cancelled":job.state==="paused"&&counts.waiting?"paused":counts.waiting?"running":counts.failed?"complete with errors":"complete";
  const completed=counts.organizer+counts.notOrganizer+counts.unverified+counts.failed;
  const inputPrice=Number(process.env.AI_INPUT_USD_PER_MILLION),outputPrice=Number(process.env.AI_OUTPUT_USD_PER_MILLION);
  const hasPrice=Boolean(process.env.AI_INPUT_USD_PER_MILLION&&process.env.AI_OUTPUT_USD_PER_MILLION)&&Number.isFinite(inputPrice)&&Number.isFinite(outputPrice)&&inputPrice>=0&&outputPrice>=0;
  const costUsd=aiCalls===0?0:hasPrice&&(inputTokens||outputTokens)?(inputTokens*inputPrice+outputTokens*outputPrice)/1e6:null;
  return {counts,state,metrics:{costUsd,costPerQualified:costUsd!==null&&counts.organizer?costUsd/counts.organizer:null,escalationRate:completed?aiEvaluated/completed:0,averageMs:completed?Math.round(duration/completed):0,aiCalls,inputTokens,outputTokens,aiEvaluated,upcoming,etaSeconds:counts.waiting&&completed?Math.round(duration/completed*counts.waiting/1000):null}};
}
const cell=v=>{v=typeof v==="object"&&v!==null?JSON.stringify(v):String(v??"");return /^[=+\-@\t\r]/.test(v)?"'"+v:v;};
export function exportRows(jr,kind) {
  const fields=jr.job.fields?.length?jr.job.fields:FIELDS.map(x=>x[0]);
  if(kind==="failed")return {head:["url","error","category","attempts"],rows:jr.rows.filter(r=>r.status==="failed").map(r=>[r.url,r.error,r.r?.errorCategory||"",r.attempts].map(cell))};
  if(kind==="unverified")return {head:["url","reason"],rows:jr.rows.filter(r=>label(r)==="NULL").map(r=>[r.url,r.r.reason].map(cell))};
  return {head:["url","classification",...fields,"reason","confidence","icp_score","source_urls","evidence","missing_fields","attempts","error"],rows:jr.rows.filter(r=>kind==="all"||label(r)==="TRUE").map(r=>[r.url,label(r),...fields.map(k=>r.r?.fields?.[k]),r.r?.reason,r.r?.confidence,r.r?.score,r.r?.evidence?.pages,r.r?.evidence?.role,r.r?.missing,r.attempts,r.error].map(cell))};
}
