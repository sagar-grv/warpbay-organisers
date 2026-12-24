import * as XLSX from "xlsx";
import {queue} from "../../../lib/screen-storage.js";
import {normalize,MAX_URLS,FIELDS,MODES,downloadTable,resultQuery,pageResults,label,FAILURE_CATEGORIES,SALES_STAGES} from "../../../lib/screen-shared.js";
import {listJobs as legacyList,readJob as legacyRead} from "../../../lib/jobs.js";
import {aiConfigured} from "../../../lib/screen-ai.js";
import {evaluateEvidence} from "../../../lib/jobscan.js";
import {logAct} from "../../../lib/activity.js";
import {queueScan} from "../../../lib/runner.js";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const fail=(error,status=400)=>Response.json({error},{status});
const workerInfo=()=>({canDispatch:process.env.VERCEL==="1"&&Boolean(process.env.GITHUB_DISPATCH_TOKEN),externalWorker:process.env.SCREEN_EXTERNAL_WORKER==="1"});
const legacy=async id=>{const jr=await legacyRead(id);if(!jr)return null;const {m,...rest}=jr;return {...rest,legacy:true};};
export async function GET(req) {
  const sp=new URL(req.url).searchParams,id=sp.get("id");
  try {
    const db=await queue();
    if(!id) {
      const jobs=await db.list();
      const old=await legacyList().catch(()=>[]);
      return Response.json({jobs:[...jobs,...old.map(j=>({...j,legacy:true}))],aiConfigured:aiConfigured(),workerReview:process.env.VERCEL_ENV==="preview"&&process.env.SCREEN_EXTERNAL_WORKER==="1"});
    }
    if(sp.has("task")){
      const jr=db.readTask?await db.readTask(id,sp.get("task")):await db.read(id);
      const row=jr?.rows.find(r=>r.url===sp.get("task"));
      if(!row)return fail("Result not found",404);
      return Response.json({job:jr.job,row,workerReview:process.env.VERCEL_ENV==="preview"&&process.env.SCREEN_EXTERNAL_WORKER==="1"});
    }
    if(sp.has("retry")){
      const kind=sp.get("retry");
      if(!["NULL","FAILED"].includes(kind))return fail("Invalid retry category");
      const failure=kind==="FAILED"&&Object.hasOwn(FAILURE_CATEGORIES,sp.get("failure"))?sp.get("failure"):"";
      if(db.retryUrls){const urls=await db.retryUrls(id,kind,failure);if(urls!==null)return Response.json({urls});}
      const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
      return Response.json({urls:jr.rows.filter(row=>label(row)===kind&&(!failure||row.r?.errorCategory===failure)).map(row=>row.url)});
    }
    if(sp.has("resultPage")){
      const options=resultQuery(sp);
      if(db.readPage){const paged=await db.readPage(id,options);if(paged)return Response.json({...paged,worker:workerInfo()});}
      const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
      return Response.json({...pageResults(jr,options),worker:workerInfo()});
    }
    if(sp.has("evidence")&&db.hasJob&&await db.hasJob(id))return Response.json({pages:await db.evidence(id,sp.get("evidence"))});
    const jr=await db.read(id)||await legacy(id);if(!jr)return fail("Job not found",404);
    if(sp.has("evidence"))return Response.json({pages:jr.legacy?[]:await db.evidence(id,sp.get("evidence"))});
    const kind=sp.get("export");
    if(kind) {
      if(!["organizers","unverified","failed","all","event_leads","qualified_leads","keyword_leads"].includes(kind))return fail("Unknown download");
      const {head,rows}=downloadTable(jr,kind);
      const base=jr.job.name.replace(/[^\w-]+/g,"_")+"-"+kind;
      if(sp.get("format")==="xlsx") {
        if(rows.some(row=>row.some(value=>value.length>32767)))return fail("An entry exceeds Excel’s cell limit. Download CSV for the complete data.",422);
        const wb=XLSX.utils.book_new();const sheet=XLSX.utils.aoa_to_sheet([head,...rows]);
        sheet["!cols"]=head.map(h=>({wch:/description|history|evidence|reason|source|upcoming events/i.test(h)?54:26}));
        sheet["!autofilter"]={ref:sheet["!ref"]};
        XLSX.utils.book_append_sheet(wb,sheet,"Screening results");
        return new Response(XLSX.write(wb,{type:"buffer",bookType:"xlsx",compression:true}),{headers:{"content-type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","content-disposition":'attachment; filename="'+base+'.xlsx"'}});
      }
      const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
      return new Response("\uFEFF"+[head,...rows].map(r=>r.map(quote).join(",")).join("\r\n"),{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="'+base+'.csv"'}});
    }
    return Response.json(jr);
  }catch(e){console.error("jobs read",e.message);return fail("Could not load screening jobs. Check worker storage configuration.",500);}
}
export async function POST(req) {
  const body=await req.json().catch(()=>({}));
  try {
    const db=await queue();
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
          const evidence=await db.evidence(body.id,body.url);if(!evidence.length)return fail("No stored evidence to evaluate");
          result={...await evaluateEvidence(evidence,{fields:jr.job.fields,conditions:jr.job.conditions,mode:jr.job.mode}),durationMs:row.r.durationMs,rendered:row.r.rendered,depth:row.r.depth};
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
        const current=await db.read(body.id);
        if(!current||current.state!=='queued'||!current.counts.waiting)return fail('Only a waiting job can request a worker.',409);
        if(!workerInfo().canDispatch)return fail('Automatic hosted dispatch is not configured. Start the local worker or run the GitHub scan workflow.',409);
        const dispatch=await queueScan({jobId:body.id,batch:5,why:'manual retry',forceDispatch:true});
        if(!dispatch.queued)return fail('Worker dispatch failed: '+(dispatch.error||'unknown error'),502);
        return Response.json({ok:true,dispatch});
      }
      if(!["pause","resume","cancel","hide"].includes(body.action))return fail("Unknown action");
      const ok=await db.state(body.id,body.action);if(!ok)return fail("Job cannot be changed");
      if(body.action==="resume"&&process.env.VERCEL==="1")await queueScan({jobId:body.id,batch:10,why:"resume"});
      return Response.json({ok:true});
    }
    if(!Array.isArray(body.urls)||!body.urls.length||body.urls.length>MAX_URLS)return fail("Upload 1 to "+MAX_URLS+" website URLs");
    const {urls,bad,dup}=normalize(body.urls);
    if(!urls.length)return fail("No valid website URLs found");
    const depth=Number(body.depth||1), mode=body.mode||"hybrid";
    if(![1,2,3].includes(depth)||!MODES.includes(mode))return fail("Invalid depth or AI mode");
    const conditions=String(body.conditions||"").trim().slice(0,2000);
    if(mode==="rules"&&conditions)return fail("Custom screening conditions require hybrid or AI-assisted mode");
    const workerReview=mode==="ai"&&process.env.VERCEL_ENV==="preview"&&process.env.SCREEN_EXTERNAL_WORKER==="1"&&urls.length===1&&!conditions&&body.reviewOf;
    if(workerReview){
      const original=await db.readTask(body.reviewOf,urls[0]);
      if(!original?.rows.some(r=>r.url===urls[0]&&r.status==="done"&&r.r?.organizer==null))return fail("Select an unresolved website for AI review.");
    }
    if(!workerReview&&(mode==="ai"||conditions)&&!aiConfigured())return fail("Configure an AI provider in the environment before using AI-assisted mode or custom conditions.");
    const fields=Array.isArray(body.fields)?[...new Set(body.fields)].filter(f=>FIELDS.some(x=>x[0]===f)):[];
    const id=await db.create({name:String(body.name||"Untitled job").slice(0,80),depth,conditions,fields,mode,urls});
    await logAct(req,{action:"create",area:"job",target:id,detail:urls.length+" websites, depth "+depth});
    let dispatch;
    if(process.env.VERCEL==="1")dispatch=await queueScan({jobId:id,batch:10,why:"screening job"});
    return Response.json({jobId:id,added:urls.length,bad,dup,dispatch});
  }catch(e){console.error("job write",e.message);return fail("Could not save screening job",500);}
}
