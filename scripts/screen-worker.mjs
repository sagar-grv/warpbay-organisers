import {queue} from "../lib/screen-storage.js";
import {jobScan} from "../lib/jobscan.js";
import {closeScreenBrowser} from "../lib/screen-crawl.js";
import {workerIdleExpired} from "../lib/worker-idle.js";

const wait=ms=>new Promise(r=>setTimeout(r,ms));
const concurrency=Math.max(1,Math.min(20,Number(process.env.WORKER_CONCURRENCY)||5));
let stopping=false;
process.on("SIGINT",()=>{stopping=true;});
process.on("SIGTERM",()=>{stopping=true;});
const db=await queue();
const job=process.env.JOB_ID||null;
const once=process.argv.includes("--once");
const deadline=process.env.RUN_MINUTES?Date.now()+Number(process.env.RUN_MINUTES)*60000:Infinity;
const idleExitSeconds=process.env.IDLE_EXIT_SECONDS;
let idleSince=Date.now();

async function processTask(task){
  let result;
  try{
    result=await jobScan(task.url,{depth:task.depth,conditions:task.conditions,fields:task.fields,mode:task.mode});
    if(result.ai?.failed&&(task.mode==="ai"||task.conditions))result={...result,failed:true,error:result.reason,errorCategory:"ai"};
  }catch(e){
    result={failed:true,error:String(e.message).slice(0,200),errorCategory:"processing"};
  }
  try{
    const accepted=await db.finish(task,result);
    console.log(accepted?"Processed":"Lease expired",task.url,result.failed?result.error:result.organizer,result.durationMs||0);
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
  console.log("WarpBay screening worker, concurrency",concurrency,job||"all jobs");
  while(!stopping&&Date.now()<deadline){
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
}finally{await Promise.allSettled(running);await closeScreenBrowser();await db.close();}

