import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp,mkdir,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import * as XLSX from "xlsx";
import {openQueue} from "../lib/screen-queue.js";
import {FIELDS} from "../lib/screen-shared.js";
import {jobScan} from "../lib/jobscan.js";
const dir=await mkdtemp(path.join(tmpdir(),"warpbay-ui-"));const shots=process.env.WB_UI_ARTIFACT_DIR?path.resolve(process.env.WB_UI_ARTIFACT_DIR):dir;await mkdir(shots,{recursive:true});
const env={...process.env,APP_PASSWORD:"isolated-local-ui-test-only",EMERGENCY_ADMIN_EMAIL:"tester@example.test",ADMIN_EMAILS:"tester@example.test",STORAGE:"local",QUEUE_FILE:path.join(dir,"queue.sqlite"),STORE_FILE:path.join(dir,"store.json"),TABS_FILE:path.join(dir,"tabs.json"),SCREEN_FREE_MODE:"0",GOOGLE_CLIENT_ID:"",SUPABASE_URL:"",SUPABASE_SERVICE_KEY:"",SCREEN_DATABASE_URL:"",VERCEL:"",VERCEL_ENV:"",GITHUB_DISPATCH_TOKEN:"",GOOGLE_SERVICE_ACCOUNT_JSON:"",SHEET_ID:""};
const q=openQueue(env.QUEUE_FILE);
const id=q.create({name:"Sample exhibition research",depth:2,mode:"rules",conditions:"",fields:FIELDS.map(([k])=>k),urls:["https://example.test/","https://events.example.test/"]});
for(const [i,t] of q.claim(2,id).entries()){
 const metadata={"@type":"Organization",name:i===0?"Example Exhibitions":"Example Venue",url:t.url,email:"team@example.test"};
 const html='<script type="application/ld+json">'+JSON.stringify(metadata)+'</script><p>'+(i===0?"We organise exhibitions.":"Venue for professional events.")+'</p>';
 const result=await jobScan(t.url,{depth:1,mode:"rules",render:false,fields:FIELDS.map(([key])=>key),fetchPage:async url=>({url,html,ok:true,code:200})});
 q.finish(t,result);
}
let earlierBatch;
for(const [k,name] of ["Trade show organisers — West region","Conference and summit prospects","Exhibition research — South region"].entries()){const urls=Array.from({length:18+k*5},(_,i)=>"https://fixture-"+k+"-"+i+".test/");const batch=q.create({name,depth:2,mode:"rules",conditions:"",fields:FIELDS.map(([f])=>f),urls});if(k===0)earlierBatch=batch;for(const [i,task] of q.claim(urls.length,batch).entries()){q.finish(task,{organizer:i%5===0?null:i%3===0?false:true,fields:{company:"Synthetic company "+(k+1)+"-"+(i+1),website:task.url,email:"research@fixture-"+k+"-"+i+".test",event_city:"Pune"},upcomingEvents:[],reason:"Synthetic browser fixture",score:74,confidence:78,evidence:{pages:[task.url],role:[]}});}if(k===1)q.state(batch,"pause");}
q.close();
const port=3197,base="http://localhost:"+port;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{env,stdio:"inherit",windowsHide:true});
let browser;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
try{
 for(let n=0;n<60;n++){try{if((await fetch(base+"/login")).ok)break;}catch{}await pause(500);}
 browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":"/usr/bin/google-chrome"),headless:true,args:["--no-first-run","--disable-extensions","--disable-gpu",...(process.env.CI?["--no-sandbox","--disable-setuid-sandbox"]:[])],userDataDir:path.join(dir,"chrome")});
 const page=await browser.newPage();
 await page.setRequestInterception(true);page.on("request",r=>r.url().startsWith(base)||r.url().startsWith("data:")?r.continue():r.abort());
 await page.setViewport({width:1440,height:1024,deviceScaleFactor:1});await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:"light"},{name:"prefers-reduced-motion",value:"no-preference"}]);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 const check=async(s)=>{await page.waitForFunction(s,{timeout:15000});};
 const click=async text=>{const ok=await page.evaluate(t=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t);if(!b)return false;b.click();return true;},text);assert(ok,"Missing "+text);};
 const overflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Page overflow");
 const shot=async name=>{await pause(380);await page.screenshot({path:path.join(shots,name+".png")});console.log("Screenshot",path.join(shots,name+".png"));};
 await page.goto(base+"/login",{waitUntil:"networkidle2"});await check(()=>document.body.innerText.includes("Welcome to WarpBay"));await check(()=>document.documentElement.dataset.theme==="dark");assert(await page.$eval(".workspace-wordmark",e=>getComputedStyle(e).backgroundImage.includes("warpbay-wordmark")));await shot("login");
 await page.type('input[type=password]',env.APP_PASSWORD);await click("Sign in");await check(()=>document.body.innerText.includes("Sample exhibition research"));await check(()=>document.body.innerText.includes("Admin console"));assert.equal(await page.$eval(".workbench-heading",el=>getComputedStyle(el).animationName),"surfaceIn");await overflow();await check(()=>document.querySelector(".outcome-metric strong")?.textContent==="71");assert(await page.$eval(".studio-ring",e=>getComputedStyle(e).backgroundImage.includes("conic-gradient")));assert(await page.$eval(".studio-ring",e=>e.getAttribute("aria-label").includes("Confirmed: 37")));assert.equal(await page.$$eval(".queue-row",rows=>rows.length),4);await page.type("input[aria-label=\"Search jobs on this page\"]","Sample exhibition");await check(()=>document.querySelectorAll(".queue-row").length===1);await click("Clear filters");await check(()=>document.querySelectorAll(".queue-row").length===4);await page.evaluate(()=>document.activeElement?.blur());await shot("jobs");
 await click("New job");await check(()=>document.querySelector("h1")?.textContent==="New screening job");await check(()=>document.body.innerText.includes("Earlier automated results are not reused"));await page.evaluate(()=>{const el=document.querySelector(".focus-upload");const dt=new DataTransfer();dt.items.add(new File(["website\nhttps://example.org\nhttps://another.org"],"fixture.csv",{type:"text/csv"}));el.dispatchEvent(new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer:dt}));window.__fixtureDrop=dt;});await check(()=>document.querySelector(".focus-upload")?.classList.contains("is-dragging"));await page.evaluate(()=>document.querySelector(".focus-upload").dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:window.__fixtureDrop})));await check(()=>document.body.innerText.includes("2 valid websites"));await click("Clear file");await page.waitForSelector("#website-addresses");await page.type("#website-addresses","example.org\nhttps://example.org\nhttps://another.org");await check(()=>document.body.innerText.includes("2 valid websites"));assert(await page.$eval(".focus-submit",b=>!b.disabled));await shot("new-job");
 // Regression: replacements must never leave a previous valid file submittable.
 const drop=async(name,contents)=>page.evaluate(({name,contents})=>{
   const dt=new DataTransfer();dt.items.add(new File([contents],name,{type:"text/plain"}));
   document.querySelector(".focus-upload").dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt}));
 },{name,contents});
 await page.evaluate(()=>{const original=File.prototype.text; File.prototype.text=function(){
   if(this.name!=="slow.csv")return original.call(this);
   return new Promise(resolve=>{window.__finishSlowRead=()=>{File.prototype.text=original;resolve("website\nwrong-batch.test");};});
 };});
 await drop("slow.csv","unused");await check(()=>document.body.innerText.includes("Reading slow.csv"));
 await drop("correct.csv",'Company;Website\r\n"Org; Inc";preflight-one.test\r\nAnother;preflight-two.test');
 await check(()=>document.body.innerText.includes("Selected file: correct.csv")&&document.body.innerText.includes("2 valid websites"));
 await page.evaluate(()=>window.__finishSlowRead());assert(await page.$eval(".screen-form",e=>e.innerText.includes("correct.csv")));
 await drop("unsupported.txt","wrong-batch.test");await check(()=>document.querySelector('[role="alert"]')?.textContent.includes("Choose a CSV"));
 assert(await page.$eval(".focus-submit",b=>b.disabled));await click("Dismiss file");await page.waitForSelector("#website-addresses");
 // Selecting the exact same workbook after clearing must work. The browser
 // entry point must still combine valid worksheets in a real .xlsx upload.
 const wb=XLSX.utils.book_new();for(const [sheet,url] of [["West","west.test"],["East","east.test"]])XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["Company","Website"],[sheet,url]]),sheet);
 const filePath=path.join(dir,"regions.xlsx");await writeFile(filePath,XLSX.write(wb,{type:"buffer",bookType:"xlsx"}));
 for(let n=0;n<2;n++){
   await (await page.$("#screen-file")).uploadFile(filePath);await check(()=>document.body.innerText.includes("Selected file: regions.xlsx")&&document.body.innerText.includes("2 valid websites"));
   assert(await page.$eval(".screen-form",el=>el.innerText.includes("All data worksheets (2)")));await click("Clear file");
   await page.waitForSelector("#website-addresses");
 }
 await drop("submit.tsv","Company\tWebsite\nA\tpreflight-one.test\nB\tpreflight-two.test\nC\tbad\nD\thttps://www.preflight-one.test");
 await check(()=>document.body.innerText.includes("1 duplicate · 1 invalid"));let posts=[];
 const recordPost=r=>{if(r.method()==="POST"&&r.url()===base+"/api/jobs")posts.push(JSON.parse(r.postData()));};
 page.on("request",recordPost);await page.$eval(".focus-submit",b=>{b.click();b.click();});
 await check(()=>document.querySelector("h1")?.textContent==="submit"&&document.body.innerText.includes("2 websites"));
 page.off("request",recordPost);assert.equal(posts.length,1,"double activation must create only one batch");
 assert.deepEqual(posts[0].urls,["https://preflight-one.test/","https://preflight-two.test/"]);
 await click("← All jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));await page.click("[data-job-id="+JSON.stringify(id)+"]");await check(()=>document.body.innerText.includes("Example Exhibitions"));await shot("results");
 await click("View");await check(()=>!!document.querySelector('[role=dialog]'));await check(()=>document.querySelector('[role=dialog]').innerText.includes("Extraction coverage")&&document.querySelector('[role=dialog]').innerText.includes("first-party pages read"));await page.evaluate(()=>{const s=[...document.querySelectorAll("summary")].find(e=>e.textContent==="Field-by-field coverage");s?.click();});await check(()=>document.querySelector('[role=dialog]').innerText.includes("Not applicable to available evidence"));await shot("evidence");await page.keyboard.press("Escape");await check(()=>!document.querySelector('[role=dialog]'));await click("← All jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));await page.click("[data-job-id="+JSON.stringify(earlierBatch)+"]");await check(()=>document.body.innerText.includes("Synthetic company"));await click("View");await check(()=>document.querySelector('[role=dialog]')?.innerText.includes("Earlier automated ownership rules."));await page.keyboard.press("Escape");await check(()=>!document.querySelector('[role=dialog]'));
 await click("Lead directory");await check(()=>!!document.querySelector("input[aria-label=\"Search directory\"]"));await page.type("input[aria-label=\"Search directory\"]","Example Exhibitions");await check(()=>document.body.innerText.includes("Example Exhibitions"));await shot("directory");await page.click(".directory-metric:nth-child(2)");await check(()=>document.querySelector('select[aria-label="Directory category"]')?.value==="confirmed");
 await click("Admin console");await check(()=>!!document.querySelector("#admin-email")&&!!document.querySelector("#limit-dailyAttempts"));await shot("admin");
 await page.setViewport({width:390,height:844,deviceScaleFactor:1});await overflow();assert.equal(await page.$eval(".workspace-nav",el=>getComputedStyle(el).position),"fixed");assert(await page.$eval(".workspace-nav",el=>el.getBoundingClientRect().bottom<=innerHeight));await shot("mobile-admin");
 await click("Screening jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));await overflow();await shot("mobile-jobs");
 await click("New job");await check(()=>!!document.querySelector("#website-addresses"));await overflow();await shot("mobile-new");
 await page.click('button[aria-label="Change color theme"]');await check(()=>document.documentElement.dataset.theme==="light");await overflow();await shot("mobile-light");
 await page.setViewport({width:1440,height:1024,deviceScaleFactor:1});await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:"light"},{name:"prefers-reduced-motion",value:"no-preference"}]);await click("Lead directory");await check(()=>!!document.querySelector("input[aria-label=\"Search directory\"]"));await page.type("input[aria-label=\"Search directory\"]","Example Exhibitions");await check(()=>document.body.innerText.includes("Example Exhibitions"));await overflow();await shot("light-directory");await page.reload({waitUntil:"networkidle2"});await check(()=>document.documentElement.dataset.theme==="light");await check(()=>document.body.innerText.includes("Sample exhibition research"));await page.click('button[aria-label="Change color theme"]');await check(()=>document.documentElement.dataset.theme==="dark");await click("Lead directory");await check(()=>!!document.querySelector("input[aria-label=\"Search directory\"]"));await page.type("input[aria-label=\"Search directory\"]","Example Exhibitions");await check(()=>document.body.innerText.includes("Example Exhibitions"));await shot("dark-directory");
 for(const width of [320,768,1024,1280]){await page.setViewport({width,height:850,deviceScaleFactor:1});await overflow();}await click("Screening jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));for(const width of [320,768,1024,1280]){await page.setViewport({width,height:850,deviceScaleFactor:1});await overflow();}await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"},{name:"prefers-color-scheme",value:"light"}]);await check(()=>getComputedStyle(document.querySelector(".workbench-heading")).animationName==="none");assert.deepEqual(errors,[]);console.log("UI smoke passed: login, job list, input validation, job results, evidence, directory filters, admin, responsive layout, dark theme and reduced motion; no live data or external scans.");
}finally{if(browser)await browser.close();server.kill();}
