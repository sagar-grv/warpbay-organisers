import {queue} from "../lib/screen-storage.js";
import {jobScan} from "../lib/jobscan.js";
import {closeScreenBrowser} from "../lib/screen-crawl.js";
import {workerIdleExpired} from "../lib/worker-idle.js";
import {freeMode,productResourceStatus} from "../lib/resource-guard.js";
import {randomUUID} from "node:crypto";
import {createLazyWorkerBlood,setupWorkerBlood} from "../lib/worker-blood.js";

const wait=ms=>new Promise(r=>setTimeout(r,ms));
// Scale floor 10: 1000-site batches need throughput; workflow file still
// defaults batch=5 (GitHub App cannot edit workflows), app dispatch sends 10.
const concurrency=Math.max(10,Math.min(20,Number(process.env.WORKER_CONCURRENCY)||10));
let stopping=false;
process.on("SIGINT",()=>{stopping=true;});
process.on("SIGTERM",()=>{stopping=true;});
const db=await queue();
const workerOwner=randomUUID();
const workerLeaseSeconds=Math.max(60,Math.min(300,Number(process.env.WORKER_LEASE_SECONDS)||180));
const hasWorkerLease=await db.acquireWorkerLease(workerOwner,workerLeaseSeconds);
if(!hasWorkerLease){
  console.log("Another screening worker is active; this scheduled run is exiting.");
  await db.close();
  process.exit(0);
}
const job=process.env.JOB_ID||null;
const once=process.argv.includes("--once");
const deadline=process.env.RUN_MINUTES?Date.now()+Math.max(Number(process.env.RUN_MINUTES),42)*60000:Infinity; // use full workflow window
const idleExitSeconds=process.env.IDLE_EXIT_SECONDS;
let idleSince=Date.now(),lastBudgetCheck=0;
const workerBlood=process.env.SCREEN_BLOOD_AUTO==="1"?createLazyWorkerBlood({startSetup:()=>!stopping&&Date.now()+60000<deadline?setupWorkerBlood():null}):undefined;
let heartbeatBusy=false;
const heartbeat=setInterval(async()=>{
  if(heartbeatBusy||stopping)return;
  heartbeatBusy=true;
  try{
    if(!await db.acquireWorkerLease(workerOwner,workerLeaseSeconds)){
      console.error("Worker lease lost; stopping new task claims.");
      stopping=true;
    }
  }catch(e){
    console.error("Worker lease renewal failed; stopping new task claims:",e.code||e.name);
    stopping=true;
  }finally{heartbeatBusy=false;}
},Math.max(15000,Math.floor(workerLeaseSeconds*1000/3)));
heartbeat.unref();

async function processTask(task){
  let result;
  try{
    result=await jobScan(task.url,{bloodPage:workerBlood,depth:task.depth,conditions:freeMode()?"":task.conditions,fields:task.fields,mode:freeMode()?"rules":process.env.SCREEN_LLM_FIRST==="1"?"ai":process.env.SCREEN_MANUAL_AI==="1"&&task.mode==="hybrid"&&!task.conditions?"rules":task.mode});
    if(freeMode()&&!result.failed&&(task.mode==="ai"||task.conditions)){result={...result,organizer:null,confidence:0,reason:"External AI/custom condition review is paused in free-only mode. Inspect the source-backed rule result."};}
    if(result.ai?.failed&&process.env.SCREEN_LLM_FIRST!=="1"&&process.env.SCREEN_MANUAL_AI==="1"&&!task.conditions)result={...result,organizer:null,confidence:0,reason:"AI could not confirm the evidence. Review the saved sources or retry later."};
    // LLM-first AI failure stays a done row with its deterministic ranked
    // extraction (lib/jobscan.js); never convert it to a failed task.
  }catch(e){
    result={failed:true,error:String(e.message).slice(0,200),errorCategory:"processing"};
  }
  try{
    const accepted=await db.finish(task,result);
    console.log(accepted?"Processed":"Lease expired",result.failed?"failed":result.organizer===true?"confirmed":result.organizer===false?"not-organiser":"review",result.durationMs||0);
  }catch(e){
    // The lease remains recoverable if a database connection is interrupted.
    console.error("Could not persist result; task will be recovered after its lease expires:",e.code||e.name);
  }
}
const running=new Set();
function startTask(task){
  const pending=processTask(task).finally(()=>running.delete(pending));
  running.add(pending);
}
try{
  console.log("WarpBay screening worker, concurrency",concurrency,job?"one job":"all jobs");
  while(!stopping&&Date.now()<deadline){
    if(freeMode()&&!running.size&&Date.now()-lastBudgetCheck>=15000){try{lastBudgetCheck=Date.now();const budget=await productResourceStatus(db);if(!budget.canScan){console.log("Free resource guard paused new claims");break;}}catch{console.log("Free resource guard unavailable; stopping safely");break;}}
    if(running.size>=concurrency){await Promise.race(running);continue;}
    let tasks;
    try{
      tasks=await db.claim(concurrency-running.size,job);
      if(!tasks.length&&job&&!running.size){const current=await db.read(job);if(!current||!current.counts.waiting||current.state==="paused")break;}
    }catch(e){
      console.error("Queue temporarily unavailable:",e.code||e.name);
      if(once)throw e;
      await wait(5000);continue;
    }
    if(tasks.length){idleSince=Date.now();for(const task of tasks)startTask(task);continue;}
    if(once&&!running.size)break;
    if(!running.size&&workerIdleExpired(idleSince,Date.now(),idleExitSeconds))break;
    await Promise.race([wait(1000),...running]);
  }
}finally{
  clearInterval(heartbeat);
  await Promise.allSettled(running);
  await db.releaseWorkerLease(workerOwner).catch(e=>console.error("Could not release worker lease:",e.code||e.name));
  await closeScreenBrowser();
  await db.close();
}
