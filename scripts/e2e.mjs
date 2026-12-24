import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import * as XLSX from "xlsx";
const base=process.env.E2E_BASE || "http://localhost:3000";
const files=JSON.parse(readFileSync("data/evaluation/optimized.json"));
const sample=files.slice(0,5).map(r=>r.url);
mkdirSync(".local/e2e",{recursive:true});
writeFileSync(".local/e2e/representative.csv","Website\n"+[...sample,sample[0]].join("\n"));
const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([["Company","Website"],["Actual sample A",sample[0]],["Actual sample B",sample[1]]]),"Prospects");
writeFileSync(".local/e2e/representative.xlsx",XLSX.write(workbook,{type:"buffer",bookType:"xlsx"}));
const browser=await puppeteer.launch({executablePath:process.env.LOCAL_CHROME,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage();await page.setViewport({width:1440,height:1000});
page.setDefaultTimeout(60000);
const errors=[];page.on("pageerror",e=>errors.push(e.message));
const clickText=async text=>{await page.waitForFunction(t=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()===t&&!b.disabled),{},text);await page.evaluate(t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t&&!b.disabled).click(),text);};
const api=path=>page.evaluate(async path=>{const r=await fetch(path);return {status:r.status,data:await r.json()};},path);
try {
 await page.goto(base+"/login",{waitUntil:"networkidle2"});
 await page.type('input[type=password]',process.env.APP_PASSWORD);
 await Promise.all([page.waitForNavigation({waitUntil:"networkidle2"}),clickText("Open")]);
 await page.waitForFunction(()=>document.body.textContent.includes("Screening jobs"));
 await clickText("New job");
 await page.waitForSelector('input[type=file]');
 await (await page.$('input[type=file]')).uploadFile(resolve(".local/e2e/representative.csv"));
 await page.waitForFunction(()=>document.body.textContent.includes("5 valid websites")&&document.body.textContent.includes("1 duplicates"));
 const first=page.waitForResponse(r=>r.url().endsWith("/api/jobs")&&r.request().method()==="POST");
 await page.evaluate(()=>document.querySelectorAll('input[name="depth"]')[0].click());
 await clickText("Screen 5 websites");
 const a=await (await first).json();assert.equal(a.added,5);assert.equal(a.dup,1);
 await page.waitForFunction(()=>document.body.textContent.includes("Job results"));
 await clickText("New job");
 await page.waitForSelector('input[type=file]');
 await (await page.$('input[type=file]')).uploadFile(resolve(".local/e2e/representative.xlsx"));
 await page.waitForFunction(()=>document.body.textContent.includes("2 valid websites"));
 const second=page.waitForResponse(r=>r.url().endsWith("/api/jobs")&&r.request().method()==="POST");
 await page.evaluate(()=>document.querySelectorAll('input[name="depth"]')[0].click());
 await clickText("Screen 2 websites");
 const b=await (await second).json();assert.equal(b.added,2);assert.notEqual(a.jobId,b.jobId);
 console.log("UI created independent CSV and Excel jobs",a.jobId,b.jobId);
 const workerWait=Date.now()+180000;
 let jobs;
 do {
   jobs=await Promise.all([a,b].map(x=>api("/api/jobs?id="+x.jobId)));
   if(jobs.every(j=>j.status===200&&j.data.counts.waiting===0))break;
   await new Promise(r=>setTimeout(r,1000));
 }while(Date.now()<workerWait);
 assert.ok(jobs.every(j=>j.status===200&&j.data.counts.waiting===0),"worker did not finish");
 assert.equal(jobs[0].data.rows.length,5);assert.equal(jobs[1].data.rows.length,2);
 const csv=await page.evaluate(async id=>{const r=await fetch("/api/jobs?id="+id+"&export=all");return {status:r.status,text:await r.text()};},a.jobId);
 assert.equal(csv.status,200);assert.match(csv.text,/classification/);
 const xlsx=await page.evaluate(async id=>{const r=await fetch("/api/jobs?id="+id+"&export=all&format=xlsx");const b=new Uint8Array(await r.arrayBuffer());return {status:r.status,bytes:[...b]};},a.jobId);
 assert.equal(xlsx.status,200);const exported=XLSX.read(Uint8Array.from(xlsx.bytes));assert.equal(XLSX.utils.sheet_to_json(exported.Sheets[exported.SheetNames[0]],{header:1}).length,6);
 await page.waitForFunction(()=>document.body.textContent.includes("Job results"));
 await new Promise(r=>setTimeout(r,4500));
 await page.screenshot({path:".local/e2e/results.png",fullPage:true});
 // Exercise the reduced workflow starting from the job directory.
 await clickText("← All jobs");
 await page.waitForSelector('[data-job-id="'+a.jobId+'"]');
 await page.screenshot({path:".local/e2e/focused-jobs.png",fullPage:true});
 await page.click('[data-job-id="'+a.jobId+'"]');
 await page.waitForFunction(()=>document.body.textContent.includes("Job results")&&document.querySelectorAll(".focus-results tbody tr").length>0);
 await page.screenshot({path:".local/e2e/focused-results.png",fullPage:true});
 const counts=jobs[0].data.counts;
 if(counts.organizer>0){
   await page.click('[aria-label^="Sales leads "]');
   await page.waitForFunction(()=>document.body.textContent.includes("Verified sales leads")&&document.querySelector(".focus-results tbody tr .status-true"));
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll(".focus-results tbody tr")].every(r=>r.querySelector(".status-true"))));
   const stageResponse=page.waitForResponse(r=>r.url().endsWith("/api/jobs")&&r.request().method()==="POST");
   await page.select(".focus-results tbody tr select","Researching");
   assert.equal((await stageResponse).status(),200);
   await page.screenshot({path:".local/e2e/focused-sales.png",fullPage:true});
 }
 if(counts.unverified+counts.failed>0){
   await page.click('[aria-label^="Review "]');
   await page.waitForFunction(()=>document.body.textContent.includes("Review queue")&&document.querySelectorAll(".focus-results tbody tr").length>0);
   await page.screenshot({path:".local/e2e/focused-review.png",fullPage:true});
   await page.click(".focus-results tbody tr button");
   await page.waitForSelector('[role="dialog"][aria-label="Source evidence"]');
   await page.waitForFunction(()=>!document.body.textContent.includes("Loading source evidence…"));
   await page.screenshot({path:".local/e2e/focused-evidence.png",fullPage:true});
   await page.keyboard.press("Escape");
   await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
 }
 if(counts.unverified>0){
   await clickText("Screen unverified at next depth");
   await page.waitForFunction(n=>document.body.textContent.includes("New screening job")&&document.body.textContent.includes(n+" valid websites"),{},counts.unverified);
   assert.equal(await page.$eval('input[name="depth"]:checked',el=>[...document.querySelectorAll('input[name="depth"]')].indexOf(el)),1);
   await page.screenshot({path:".local/e2e/focused-retry.png",fullPage:true});
   const retryResponse=page.waitForResponse(r=>r.url().endsWith("/api/jobs")&&r.request().method()==="POST");
   await clickText("Screen "+counts.unverified+" websites");
   const retry=await (await retryResponse).json();assert.notEqual(retry.jobId,a.jobId);
   const retryDetails=await api("/api/jobs?id="+retry.jobId);assert.equal(retryDetails.data.job.depth,2);
   const old=await api("/api/jobs?id="+a.jobId);assert.equal(old.data.rows.length,5);assert.equal(old.data.job.depth,1);
   let retried; const retryLimit=Date.now()+180000; do {retried=await api("/api/jobs?id="+retry.jobId);if(retried.data.counts?.waiting===0)break;await new Promise(r=>setTimeout(r,1000));} while(Date.now()<retryLimit);
   assert.equal(retried.data.counts.waiting,0);console.log("Independent deeper retry completed",JSON.stringify(retried.data.counts));
 }

 console.log("E2E results",JSON.stringify(jobs.map(j=>({id:j.data.job.id,counts:j.data.counts,metrics:j.data.metrics}))));
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
