// Standalone worker. Multiple Supabase or SQLite workers may safely contend for tasks.
import {queue} from "../lib/screen-storage.js";
import {jobScan} from "../lib/jobscan.js";
import {closeScreenBrowser} from "../lib/screen-crawl.js";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const concurrency=Math.max(1,Math.min(20,Number(process.env.WORKER_CONCURRENCY)||5));
let stopping=false;
process.on("SIGINT",()=>{stopping=true;});process.on("SIGTERM",()=>{stopping=true;});
const db=await queue();
const job=process.env.JOB_ID || null;
const once=process.argv.includes("--once");
const deadline=process.env.RUN_MINUTES?Date.now()+Number(process.env.RUN_MINUTES)*60000:Infinity;
try {
  console.log("WarpBay screening worker, concurrency",concurrency,job||"all jobs");
  while(!stopping&&Date.now()<deadline) {
    const tasks=await db.claim(concurrency,job);
    if(!tasks.length) {
      if(once)break;
      if(job){const j=await db.read(job);if(!j||!j.counts.waiting||j.state==="paused")break;}
      await wait(1000);continue;
    }
    await Promise.all(tasks.map(async t=>{
      try {
        let result=await jobScan(t.url,{depth:t.depth,conditions:t.conditions,fields:t.fields,mode:t.mode});
        if(result.ai?.failed && (t.mode==="ai"||t.conditions))result={...result,failed:true,error:result.reason,errorCategory:"ai"};
        const accepted=await db.finish(t,result);
        console.log(accepted?"Processed":"Lease expired",t.url,result.failed?result.error:result.organizer,result.durationMs||0);
      } catch(e) {await db.finish(t,{failed:true,error:String(e.message).slice(0,200),errorCategory:"processing"});}
    }));
  }
} finally {await closeScreenBrowser();await db.close();}
