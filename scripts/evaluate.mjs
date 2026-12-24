import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {performance} from "node:perf_hooks";
import * as XLSX from "xlsx";
import {normalize} from "../lib/screen-shared.js";
import {qualify} from "../lib/qualify.js";
import {decide as oldDecide} from "../tests/baseline/decide.js";
import {classifyRole} from "../lib/decide.js";
import {jobScan} from "../lib/jobscan.js";
import {closeScreenBrowser} from "../lib/screen-crawl.js";
const root=new URL("../",import.meta.url);
const wb=XLSX.read(readFileSync(new URL("data/ICP.xlsx",root)));
const mixed=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
const clean=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[1]],{header:1}).slice(1);
const urlFor=s=>normalize([s]).urls[0]||"";
const domain=s=>{const u=urlFor(s);return u?new URL(u).hostname.replace(/^www\./,""):"";};
const cleanDomains=new Set(clean.map(r=>domain(r[2])).filter(Boolean));
function metrics(rows) {
  const count={tp:0,fp:0,tn:0,fn:0,unverified:0,failed:0,positiveUnverified:0,negativeUnverified:0};
  for(const r of rows){
    if(r.failed){count.failed++;continue;}
    if(r.actual===null){count.unverified++;count[r.expected?"positiveUnverified":"negativeUnverified"]++;continue;}
    count[r.expected?(r.actual?"tp":"fn"):(r.actual?"fp":"tn")]++;
  }
  const {tp,fp,tn,fn}=count, positives=rows.filter(r=>r.expected).length,negatives=rows.length-positives;
  const precision=tp+fp?tp/(tp+fp):null,recall=positives?tp/positives:null;
  const times=rows.map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b);
  const percentile=p=>times.length?times[Math.ceil(times.length*p)-1]:null;
  return {...count,total:rows.length,precision,recall,f1:precision!==null&&recall!==null&&precision+recall?2*precision*recall/(precision+recall):null,falsePositiveRate:negatives?fp/negatives:null,falseNegativeRate:positives?fn/positives:null,unverifiedRate:rows.length?count.unverified/rows.length:null,avgMs:times.reduce((a,b)=>a+b,0)/(times.length||1),medianMs:percentile(.5),p95Ms:percentile(.95)};
}
const snippetSet=mixed.filter(r=>r.Snippet&&["Yes","No"].includes(r.Verdict)&&!(r.Verdict==="No"&&cleanDomains.has(domain(r.URL))));
const snippets={baseline:[],optimized:[]};
for(const row of snippetSet) {
  const expected=row.Verdict==="Yes",text=String(row.Snippet),url=urlFor(row.URL);
  let start=performance.now();const qual=qualify({url,texts:[text]});
  const old=await oldDecide({url,qual,text,margin:qual.yes-qual.no});snippets.baseline.push({expected,actual:old.organizer,ms:performance.now()-start});
  start=performance.now();const next=classifyRole([{url,text}]);snippets.optimized.push({expected,actual:next.organizer,ms:performance.now()-start});
}
const summary={historicalSnippetReplay:{note:"Historical labels are provisional. Conflicting clean-domain negatives excluded. Old qualification receives only the same stored snippet as new classifier, not the original crawl. Timings are CPU-only.",baseline:metrics(snippets.baseline),optimized:metrics(snippets.optimized)}};
mkdirSync(new URL("data/evaluation/",root),{recursive:true});
if(process.argv.includes("--live")||process.argv.includes("--reuse-baseline")){
  const reuse=process.argv.includes("--reuse-baseline");
  // Deterministic held-out actual URLs; sample spans clean positives, mixed negatives, and two historical errors.
  const mixedDomains=new Set(mixed.map(r=>domain(r.URL)));
  const positives=clean.filter(r=>!mixedDomains.has(domain(r[2]))).filter((_,i)=>i%37===0).slice(0,5).map(r=>({url:urlFor(r[2]),expected:true,source:"clean"}));
  const negatives=mixed.filter(r=>r.Verdict==="No"&&!cleanDomains.has(domain(r.URL))&&/fabricator|venue|service|software|hotel/i.test(String(r.Flags)+" "+String(r.Snippet))).filter((_,i)=>i%13===0).slice(0,5).map(r=>({url:urlFor(r.URL),expected:false,source:"mixed"}));
  const errors=mixed.filter(r=>r.Verdict==="Error").slice(0,2).map(r=>({url:urlFor(r.URL),expected:null,source:"historical error"}));
  const sample=reuse?JSON.parse(readFileSync(new URL("data/evaluation/baseline.json",root))).map(({url,expected,source})=>({url,expected,source})):[...positives,...negatives,...errors];
  const baselineUrl=new URL("../.local/baseline/warpbay-organisers-main/lib/jobscan.js",import.meta.url);
  const {jobScan:original}=reuse?{jobScan:null}:await import(baselineUrl);
  const runs=reuse?{baseline:JSON.parse(readFileSync(new URL("data/evaluation/summary.json",root))).live.runs.baseline}:{};
  const configurations=[["baseline",original,1],["optimized",jobScan,5],["optimizedSequential",jobScan,1]];
  for(const [name,scan,concurrency] of configurations.filter(r=>!reuse||r[0]!=="baseline")) {
    const rows=[],t0=performance.now(),cpu=process.cpuUsage();let peakRss=process.memoryUsage().rss;
    for(let i=0;i<sample.length;i+=concurrency)await Promise.all(sample.slice(i,i+concurrency).map(async r=>{
      const start=performance.now();
      let outcome;
      try{outcome=await scan(r.url,{depth:1,render:false,mode:"rules"});}catch(e){outcome={failed:true,error:String(e.message).slice(0,120)};}
      const elapsed=performance.now()-start;
      rows.push({...r,actual:outcome.organizer??null,failed:Boolean(outcome.failed),ms:elapsed,error:outcome.error||"",fields:outcome.fields,evidence:outcome.evidence});
      peakRss=Math.max(peakRss,process.memoryUsage().rss);console.log(name,r.url,outcome.failed?"FAILED":String(outcome.organizer),Math.round(elapsed));
    }));
    const elapsed=performance.now()-t0,used=process.cpuUsage(cpu);
    runs[name]={concurrency,elapsedMs:elapsed,websitesPerMinute:sample.length*60000/elapsed,peakRssMb:peakRss/1048576,cpuMs:(used.user+used.system)/1000,accuracy:metrics(rows.filter(r=>r.expected!==null)),technicalFailures:rows.filter(r=>r.failed).length,allTiming:metrics(rows),aiCalls:0,browserFallbacks:0};
    writeFileSync(new URL("data/evaluation/"+name+".json",root),JSON.stringify(rows,null,2));
  }
  summary.live={note:"Homepage only, rules only, rendering disabled for a matched comparison; reference labels provisional, not independently adjudicated.",sampleSize:sample.length,runs};
  await closeScreenBrowser();
}
const target=new URL("data/evaluation/summary.json",root);
if(!summary.live&&existsSync(target))summary.live=JSON.parse(readFileSync(target)).live;
writeFileSync(target,JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
