import { randomUUID } from "node:crypto";
import { summarize } from "./screen-shared.js";
import { legacyDbPatch } from "./resource-guard.js";
const remote=()=>process.env.STORAGE==="supabase" && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY;
async function request(path,options={}) {
  const key=process.env.SUPABASE_SERVICE_KEY;
  const response=await fetch(process.env.SUPABASE_URL+"/rest/v1/"+path,{...options,headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error("Screening store "+response.status+": "+(await response.text()).slice(0,150));
  return response.json();
}
const rpc=(name,data)=>request("rpc/"+name,{method:"POST",body:JSON.stringify(data)});
async function all(path) {
  const out=[];
  for(let offset=0;;offset+=1000) {
    const rows=await request(path+"&limit=1000&offset="+offset);
    out.push(...rows);if(rows.length<1000)return out;
  }
}
const row=t=>({url:t.url,status:t.status,attempts:t.attempts,error:t.error,at:t.at,...(t.result?{r:t.result}:{})});
const pg={
  resourceStatus:()=>rpc("screen_resource_status",{}),
  updateResourcePolicy:(patch,actor)=>rpc("screen_update_resource_policy",{p_patch:legacyDbPatch(patch),p_actor:actor}),
  reserveApi:bytes=>rpc("screen_reserve_api",{p_bytes:bytes}),
  create:j=>rpc("screen_create",{p_id:randomUUID(),p_name:j.name,p_depth:j.depth,p_conditions:j.conditions,p_fields:j.fields,p_mode:j.mode,p_urls:j.urls}),
  acquireWorkerLease:(owner,ttl=180)=>rpc("screen_worker_acquire",{p_name:"screening",p_owner:owner,p_ttl_seconds:ttl}),
  releaseWorkerLease:owner=>rpc("screen_worker_release",{p_name:"screening",p_owner:owner}),
  async list(){
    const jobs=await all("screen_jobs?select=*&state=neq.hidden&order=at.desc,id");
    // List only summaries; task results are fetched per job to retain compatibility with the UI.
    return Promise.all(jobs.map(async job=>{const rows=(await all("screen_tasks?select=url,status,attempts,result,error,at&job_id=eq."+job.id+"&order=url")).map(row);return {...job,...summarize(job,rows)};}));
  },
  async read(id){
    if(!/^[\da-f-]{36}$/i.test(id))return null;
    const [job]=await request("screen_jobs?select=*&id=eq."+id);if(!job)return null;
    const rows=(await all("screen_tasks?select=*&job_id=eq."+id+"&order=url")).map(row);return {job,rows,...summarize(job,rows)};
  },
  state:(id,action)=>rpc("screen_state",{p_id:id,p_action:action}),
  claim:(limit,jobId=null)=>rpc("screen_claim",{p_limit:limit,p_id:jobId}),
  finish:(task,result)=>{const {pageEvidence=[],...data}=result;return rpc("screen_finish",{p_id:task.job_id,p_url:task.url,p_token:task.lease_token,p_result:data,p_pages:pageEvidence,p_error:result.failed?(result.error||"Processing failed"):null});},
  async evidence(id,url){return (await all("screen_pages?select=evidence&job_id=eq."+id+"&url=eq."+encodeURIComponent(url)+"&order=source")).map(p=>p.evidence);},
  saveEvaluation:(id,url,expectedAt,result)=>rpc("screen_save_evaluation",{p_id:id,p_url:url,p_expected_at:expectedAt,p_result:result}),
  review:(id,url,organizer,reason)=>rpc("screen_review",{p_id:id,p_url:url,p_organizer:organizer,p_reason:reason}),
  close(){}
};
let local, direct;
export async function queue() {
  if(process.env.SCREEN_DATABASE_URL){
    if(!direct){const {openPostgresQueue}=await import("./screen-postgres.js");direct=openPostgresQueue(process.env.SCREEN_DATABASE_URL);}
    return direct;
  }
  if(remote())return pg;
  if(process.env.VERCEL==="1")throw new Error("Configure isolated Supabase screening storage");
  if(!local){const {openQueue}=await import("./screen-queue.js");local=openQueue();}
  return local;
}
