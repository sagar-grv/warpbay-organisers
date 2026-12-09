import { scanOne } from "./lib/scrape.js"; import fs from "fs";
const urls = fs.readFileSync("/tmp/marked-urls.txt","utf8").split("\n").filter(Boolean);
const t=Date.now(); const r=await Promise.all(urls.map(u=>scanOne(u,{ai:false}).catch(e=>({status:"err",url:u}))));
for (const x of r) console.log((x.name||x.url).slice(0,28).padEnd(28), x.status, x.qual?.verdict, x.crawl?.passes, x.crawl?.pages, x.crawl?.early||"");
console.log("ms", Date.now()-t); process.exit(0)
