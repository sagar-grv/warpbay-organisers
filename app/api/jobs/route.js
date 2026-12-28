import * as XLSX from "xlsx";
import {queue} from "../../../lib/screen-storage.js";
import {domainKey} from "../../../lib/lead-catalog.js";
import {normalize,MAX_URLS,FIELDS,MODES,downloadTable,resultQuery,pageResults,label,FAILURE_CATEGORIES,SALES_STAGES} from "../../../lib/screen-shared.js";
import {readJob as legacyRead} from "../../../lib/jobs.js";
import {aiConfigured} from "../../../lib/screen-ai.js";
import {evaluateEvidence} from "../../../lib/jobscan.js";
import {logAct} from "../../../lib/activity.js";
import {queueScan} from "../../../lib/runner.js";
import {requireProductPermission} from "../../../lib/product-access.js";
import {freeMode,productResourceStatus,reserveProductRead,jsonWithinLimit} from "../../../lib/resource-guard.js";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const fail=(error,status=400)=>Response.json({error},{status});
const workerReviewAvailable=()=>!freeMode()&&(process.env.SCREEN_WORKER_AI==="1"||(process.env.VERCEL_ENV==="preview"&&process.env.SCREEN_EXTERNAL_WORKER==="1"));
const workerInfo=()=>({canDispatch:process.env.VERCEL==="1"&&Boolean(process.env.GITHUB_DISPATCH_TOKEN),externalWorker:process.env.SCREEN_EXTERNAL_WORKER==="1"});
const legacy=async id=>{const jr=await legacyRead(id);if(!jr)return null;const {m,...rest}=jr;return {...rest,legacy:true};};
export async function GET(req) {
  const sp=new URL(req.url).searchParams,id=sp.get("id");
  const access=await requireProductPermission(req,sp.has("export")?"export":"read");if(access.error)return access.error;
  try {
    const db=await queue();
    if(freeMode()&&!db.listPage)return fail("Paginated database connection unavailable; reads paused to protect free resources.",503);
    const estimated=sp.has("export")?3500000:sp.has("evidence")?900000:sp.has("retry")?1000000:id?750000:150000;const budgetError=await reserveProductRead(db,estimated);if(budgetError)return budgetError;
    if(!id) {
      const page=Math.max(0,Math.min(100000,Math.floor(Number(sp.get("jobsPage"))||0)));
      const result=db.listPage?await db.listPage(page):{jobs:await db.list(),page:0,pageSize:50};
      if(!jsonWithinLimit(result,150000))return fail("Reduce the job list size",413);
      const resource=await productResourceStatus(db);
      return Response.json({...result,total:result.total??result.jobs.length,resource,aiConfigured:aiConfigured(),workerReview:workerReviewAvailable()});
    }
    if(sp.has("task")){
      const jr=db.readTask?await db.readTask(id,sp.get("task")):await db.read(id);
      const row=jr?.rows.find(r=>r.url===sp.get("task"));
      if(!row)return fail("Result not found",404);
      return Response.json({job:jr.job,row,workerReview:workerReviewAvailable()});
    }
    if(sp.has("retry")){
      const kind=sp.get("retry");
      if(!["NULL","FAILED"].includes(kind))return fail("Invalid retry category");
      const failure=kind==="FAILED"&&Object.hasOwn(FAILURE_CATEGORIES,sp.get("failure"))?sp.get("failure"):"";
      if(db.retryUrls){const urls=await db.retryUrls(id,kind,failure);if(urls!==null){if(urls.length>1000)return fail("More than 1,000 matching websites. Export a part and create a smaller retry job.",413);return Response.json({urls});}}
      const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
      return Response.json({urls:jr.rows.filter(row=>label(row)===kind&&(!failure||row.r?.errorCategory===failure)).map(row=>row.url)});
    }
    if(sp.has("resultPage")){
      const options=resultQuery(sp);
      if(db.readPage){const paged=await db.readPage(id,options);if(paged){if(!jsonWithinLimit(paged,750000))return fail("Result page exceeds free response size; use narrower filters.",413);const resource=paged.counts?.waiting?await productResourceStatus(db):null;return Response.json({...paged,worker:workerInfo(),resource});}}
      const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
      return Response.json({...pageResults(jr,options),worker:workerInfo()});
    }
    if(sp.has("evidence")&&db.hasJob&&await db.hasJob(id)){const payload={pages:await db.evidence(id,sp.get("evidence"))};return jsonWithinLimit(payload,900000)?Response.json(payload):fail("Evidence exceeds the free response size; inspect source URLs.",413);}
    const kind=sp.get("export");
    if(kind) {
      if(!["organizers","unverified","failed","all","event_leads","qualified_leads","keyword_leads","ranked"].includes(kind))return fail("Unknown download");
      const part=Math.max(0,Math.min(100000,Math.floor(Number(sp.get("part"))||0)));
      let jr=db.exportChunk?await db.exportChunk(id,kind,part):await db.read(id)||await legacy(id);
      if(!jr)return fail("Job not found",404);
      if(!db.exportChunk)jr={...jr,rows:jr.rows.slice(part*500,(part+1)*500)};
      const {head,rows}=downloadTable(jr,kind);
      if(!jsonWithinLimit({head,rows},3000000))return fail("Export part exceeds the free response limit. Use a narrower export or filter into smaller jobs.",413);
      const base=jr.job.name.replace(/[^\w-]+/g,"_")+"-"+kind+"-part-"+(part+1);
      if(sp.get("format")==="xlsx") {
        if(rows.some(row=>row.some(value=>value.length>32767)))return fail("An entry exceeds Excel’s cell limit. Download CSV for the complete data.",422);
        const wb=XLSX.utils.book_new();const sheet=XLSX.utils.aoa_to_sheet([head,...rows]);
        sheet["!cols"]=head.map(h=>({wch:/description|history|evidence|reason|source|upcoming events/i.test(h)?54:26}));
        sheet["!autofilter"]={ref:sheet["!ref"]};
        XLSX.utils.book_append_sheet(wb,sheet,"Screening results");
        const workbook=XLSX.write(wb,{type:"buffer",bookType:"xlsx",compression:true});if(workbook.length>3500000)return fail("Excel export too large",413);return new Response(workbook,{headers:{"content-type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","content-disposition":'attachment; filename="'+base+'.xlsx"'}});
      }
      const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
      const csv="\uFEFF"+[head,...rows].map(r=>r.map(quote).join(",")).join("\r\n");if(Buffer.byteLength(csv)>3500000)return fail("CSV export too large",413);return new Response(csv,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="'+base+'.csv"'}});
    }
    if(db.readPage&&!sp.has("evidence")){const page=await db.readPage(id,resultQuery(new URLSearchParams()));if(page&&page.job.total>25)return fail("Large job: request resultPage for paginated results.",413);}
    const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
    if(sp.has("evidence"))return Response.json({pages:jr.legacy?[]:await db.evidence(id,sp.get("evidence"))});
    if(!jsonWithinLimit(jr,750000))return fail("Large job: use the paginated results view.",413);return Response.json(jr);
  }catch(e){console.error("jobs read",e.code||e.name);return fail("Could not load screening jobs. Check worker storage configuration.",500);}
}
export async function POST(req) {
  const body=await req.json().catch(()=>({}));
  if(!jsonWithinLimit(body,2500000))return fail("Upload a smaller website list or split it into batches.",413);
  const permission=["review","reclassify","stage"].includes(body.action)?"review":"scan";
  const access=await requireProductPermission(req,permission);if(access.error)return access.error;
  if(body.action==="hide"&&access.user?.role!=="system"&&access.user?.role!=="admin")return fail("Only administrators can archive a job",403);
  try {
    const db=await queue();
    if(!["pause","cancel","hide"].includes(body.action)){const e=await reserveProductRead(db,10000);if(e)return e;}
    if(body.action) {
      if(!body.id)return fail("Job ID required");
      const taskAction=["review","reclassify","stage"].includes(body.action);
      let jr;
      if(taskAction&&db.readTask)jr=await db.readTask(body.id,body.url);
      else if(!taskAction&&db.hasJob){if(!await db.hasJob(body.id))return fail("Job not found",404);}
      else jr=await db.read(body.id);
      if((taskAction||!db.hasJob)&&!jr)return fail("Job not found",404);
      if(body.action==="reclassify"||body.action==="stage") {
        const row=jr.rows.find(r=>r.url===body.url&&r.status==="done");if(!row)return fail("Result not found",404);
        let result;
        if(body.action==="stage"){
          if(row.r.organizer!==true||!SALES_STAGES.includes(body.stage))return fail("Invalid sales stage");
          result={...row.r,...(row.r.engine==="human"?{reviewedAt:row.r.reviewedAt||row.at}:{}),stage:body.stage,stageUpdatedAt:new Date().toISOString()};
        }else{
          const evidence=await db.evidence(body.id,body.url);if(!evidence.length||row.r?.evidenceLimited)return fail("Complete stored evidence is unavailable; rescan at lower depth.");
          result={...await evaluateEvidence(evidence,{fields:jr.job.fields,conditions:freeMode()?"":jr.job.conditions,mode:freeMode()?"rules":jr.job.mode}),durationMs:row.r.durationMs,rendered:row.r.rendered,depth:row.r.depth};
          if(row.r.engine==="human"){result={...result,automaticEvaluation:{organizer:result.organizer,reason:result.reason,engine:result.engine},organizer:row.r.organizer,reason:row.r.reason,engine:"human",reviewedAt:row.r.reviewedAt||row.at,confidence:null};}
          if(row.r.stage){result.stage=row.r.stage;result.stageUpdatedAt=row.r.stageUpdatedAt||row.at;}
        }
        if(!await db.saveEvaluation(body.id,body.url,row.at,result))return fail("Result changed; refresh and try again",409);
        return Response.json({ok:true});
      }
      if(body.action==="review") {
        if(![true,false,null].includes(body.organizer)||!String(body.reason||"").trim())return fail("A classification and review reason are required");
        const row=jr.rows.find(r=>r.url===body.url&&r.status==="done");if(!row)return fail("Result not found",404);
        const decision={...row.r,organizer:body.organizer,reason:String(body.reason).slice(0,1000),engine:"human",reviewedAt:new Date().toISOString(),confidence:null};
        if(row.r.stage)decision.stageUpdatedAt=row.r.stageUpdatedAt||row.at;
        return await db.saveEvaluation(body.id,body.url,row.at,decision)?Response.json({ok:true}):fail("Result changed; refresh and try again",409);
      }
      if(body.action==='start'){
        const resource=await productResourceStatus(db);if(!resource.canScan)return fail(resource.blocked.join("; ")||"Free scan budget paused",429);
        const current=db.readPage?await db.readPage(body.id,resultQuery(new URLSearchParams())):await db.read(body.id);
        if(!current||current.state!=='queued'||!current.counts.waiting)return fail('Only a waiting job can request a worker.',409);
        if(!workerInfo().canDispatch)return fail('Automatic hosted dispatch is not configured. Start the local worker or run the GitHub scan workflow.',409);
        const dispatch=await queueScan({jobId:body.id,batch:10,why:'manual retry',forceDispatch:true});
        if(!dispatch.queued)return fail('Worker dispatch failed: '+(dispatch.error||'unknown error'),502);
        return Response.json({ok:true,dispatch});
      }
      if(!["pause","resume","cancel","hide"].includes(body.action))return fail("Unknown action");
      const ok=await db.state(body.id,body.action);if(!ok)return fail("Job cannot be changed");
      if(body.action==="resume"&&process.env.VERCEL==="1"&&(await productResourceStatus(db)).canScan)await queueScan({jobId:body.id,batch:10,why:"resume"});
      return Response.json({ok:true});
    }
    if(!Array.isArray(body.urls)||!body.urls.length||body.urls.length>MAX_URLS)return fail("Upload 1 to "+MAX_URLS+" website URLs");
    const normalized=normalize(body.urls);let urls=normalized.urls;const {bad,dup}=normalized;
    if(!urls.length)return fail("No valid website URLs found");
    const depth=Number(body.depth||1), requestedMode=body.mode||"hybrid", mode=freeMode()?"rules":requestedMode;
    if(![1,2,3].includes(depth)||!MODES.includes(requestedMode))return fail("Invalid depth or AI mode");
    const conditions=String(body.conditions||"").trim().slice(0,2000);
    if(freeMode()&&(requestedMode==="ai"||conditions))return fail("External AI and custom AI conditions are disabled in free-only mode.",403);
    if(mode==="rules"&&conditions)return fail("Custom screening conditions require hybrid or AI-assisted mode");
    const workerReview=mode==="ai"&&workerReviewAvailable()&&urls.length===1&&!conditions&&body.reviewOf;
    if(workerReview){
      const original=await db.readTask(body.reviewOf,urls[0]);
      if(!original?.rows.some(r=>r.url===urls[0]&&r.status==="done"&&r.r?.organizer==null))return fail("Select an unresolved website for AI review.");
    }
    if(!workerReview&&(mode==="ai"||conditions)&&!aiConfigured())return fail("Configure an AI provider in the environment before using AI-assisted mode or custom conditions.");
    let reused=0;if(body.reuseRecent===true&&mode==="rules"&&db.recentResolvedDomains){const recent=new Set(await db.recentResolvedDomains(urls.map(domainKey),depth));const remaining=urls.filter(u=>!recent.has(domainKey(u)));reused=urls.length-remaining.length;urls=remaining;if(!urls.length)return Response.json({jobId:null,added:0,reused,bad,dup,message:"All submitted domains have recent resolved evidence. Open the Lead directory or disable reuse for a fresh scan."});}
    const fields=Array.isArray(body.fields)?[...new Set(body.fields)].filter(f=>FIELDS.some(x=>x[0]===f)):[];
    const id=await db.create({name:String(body.name||"Untitled job").slice(0,80),depth,conditions,fields,mode,urls});
    await logAct(req,{action:"create",area:"job",target:id,detail:urls.length+" websites, depth "+depth});
    let dispatch;
    const resource=await productResourceStatus(db);
    if(process.env.VERCEL==="1"){if(resource.canScan)dispatch=await queueScan({jobId:id,batch:10,why:"screening job"});else dispatch={queued:true,runner:"budget-wait",jobId:id,why:resource.blocked.join("; ")};}
    return Response.json({jobId:id,added:urls.length,bad,dup,reused,dispatch});
  }catch(e){console.error("job write",e.code||e.name);return /^Free resource limit:/.test(e.message||"")?fail(e.message,429):fail("Could not save screening job",500);}
}
