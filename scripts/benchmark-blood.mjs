// No external requests. Use only verified worker setup and the unchanged
// production jobScan path with injected synthetic HTTP responses.
import {performance} from "node:perf_hooks";
import {jobScan} from "../lib/jobscan.js";
import {createBloodRenderer} from "../lib/blood-renderer.js";
import {cases,url} from "./fixtures/blood-benchmark-cases.mjs";
const now=new Date("2026-12-27T00:00:00Z"),repeats=Math.min(3,Math.max(1,Number(process.argv[2])||3));
const render=createBloodRenderer(),rows=[];
for(let i=0;i<repeats;i++)for(const f of cases)for(const engine of i%2?["blood","http"]:["http","blood"]){
  let calls=0,onlineCalls=0;
  const start=performance.now();
  const r=await jobScan(url(f.id),{depth:1,mode:"rules",now,render:engine==="blood",fetchPage:async u=>{if(u!==url(f.id))throw Error("fixture only");return {url:u,ok:!f.status,code:f.status||200,html:f.html,err:f.status?"HTTP "+f.status:undefined};},
    bloodPage:engine==="blood"?async p=>{calls++;return render(p);}:null,renderPage:async()=>{onlineCalls++;return null;}});
  const decision=r.failed?"failed":r.organizer,values={correct:0,missing:0,wrong:0,forbidden:0,wrongSource:0};
  for(const [k,v] of Object.entries(f.fields||{})){if(r.fields?.[k]===v){values.correct++;if(r.fieldSources?.[k]!==url(f.id))values.wrongSource++;}else if(r.fields?.[k])values.wrong++;else values.missing++;}
  for(const k of f.absent||[])if(r.fields?.[k])values.forbidden++;
  rows.push({id:f.id,engine,repeat:i+1,expected:f.label,decision,values,calls,onlineCalls,rendered:r.rendered,renderEngine:r.renderEngine,ms:+(performance.now()-start).toFixed(2)});
}
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const metrics={};
for(const engine of ["http","blood"]){
  const all=rows.filter(x=>x.engine===engine),first=all.filter(x=>x.repeat===1);
  metrics[engine]={matches:first.filter(x=>x.decision===x.expected).length,total:first.length,unsupported:first.filter(x=>x.decision===true&&x.expected!==true).length,...Object.fromEntries(["correct","missing","wrong","forbidden","wrongSource"].map(k=>[k,first.reduce((n,x)=>n+x.values[k],0)])),renderCalls:all.reduce((n,x)=>n+x.calls,0),accepted:first.filter(x=>x.renderEngine==="blood").length,securedFallbackRequests:all.reduce((n,x)=>n+x.onlineCalls,0),medianMs:median(all.map(x=>x.ms)),meanMs:+(all.reduce((n,x)=>n+x.ms,0)/all.length).toFixed(2)};
}
console.log(JSON.stringify({repeats,metrics,rows},null,2));
if(process.env.BLOOD_READY==="1"&&!(metrics.blood.matches===12&&metrics.blood.correct===68&&metrics.blood.unsupported===0&&metrics.blood.wrong===0&&metrics.blood.forbidden===0&&metrics.blood.wrongSource===0&&metrics.blood.accepted===8))throw Error("synthetic fidelity gate failed");
