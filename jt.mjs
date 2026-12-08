import fs from "fs"; import { jobScan } from "./lib/jobscan.js";
const urls=fs.readFileSync("/tmp/marked-urls.txt","utf8").split("\n").filter(Boolean);
const rs=await Promise.all(urls.map(u=>jobScan(u,{depth:1}).then(r=>[u,r]).catch(e=>[u,{failed:1,error:e.message}])));
let diff=0; for(const [u,r] of rs){ const was=r.rule==="Next stage"?true:r.rule==="No"?false:null; const ch=!r.failed&&was!==r.organizer; if(ch)diff++; console.log(u.slice(7,34).padEnd(28), r.failed?"FAILED "+r.error:(r.rule+" -> "+r.organizer+" "+r.engine+(ch?"   <== changed":"")));}
console.log("changed by meta rule:",diff); process.exit(0)
