import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import {openQueue} from "../lib/screen-queue.js";
import {FIELDS} from "../lib/screen-shared.js";
const dir=await mkdtemp(path.join(tmpdir(),"warpbay-ui-"));
const env={...process.env,APP_PASSWORD:"isolated-local-ui-test-only",EMERGENCY_ADMIN_EMAIL:"tester@example.test",ADMIN_EMAILS:"tester@example.test",STORAGE:"local",QUEUE_FILE:path.join(dir,"queue.sqlite"),STORE_FILE:path.join(dir,"store.json"),TABS_FILE:path.join(dir,"tabs.json"),SCREEN_FREE_MODE:"0",GOOGLE_CLIENT_ID:"",SUPABASE_URL:"",SUPABASE_SERVICE_KEY:"",SCREEN_DATABASE_URL:"",VERCEL:"",VERCEL_ENV:"",GITHUB_DISPATCH_TOKEN:"",GOOGLE_SERVICE_ACCOUNT_JSON:"",SHEET_ID:""};
const q=openQueue(env.QUEUE_FILE);
const id=q.create({name:"Sample exhibition research",depth:2,mode:"rules",conditions:"",fields:FIELDS.map(([k])=>k),urls:["https://example.test/","https://events.example.test/"]});
for(const [i,t] of q.claim(2,id).entries()) q.finish(t,{organizer:i===0?true:null,fields:{company:i===0?"Example Exhibitions":"Example Venue",website:t.url,email:"team@example.test",event_city:"Pune"},upcomingEvents:[],reason:"Synthetic UI fixture",score:72,confidence:83,evidence:{pages:[t.url],role:[{role:"organiser",excerpt:"We organise Expo",url:t.url}]}});
for(const [k,name] of ["Trade show organisers — West region","Conference and summit prospects","Exhibition research — South region"].entries()){const urls=Array.from({length:18+k*5},(_,i)=>"https://fixture-"+k+"-"+i+".test/");const batch=q.create({name,depth:2,mode:"rules",conditions:"",fields:FIELDS.map(([f])=>f),urls});for(const [i,task] of q.claim(urls.length,batch).entries()){q.finish(task,{organizer:i%5===0?null:i%3===0?false:true,fields:{company:"Synthetic company "+(k+1)+"-"+(i+1),website:task.url,email:"research@fixture-"+k+"-"+i+".test",event_city:"Pune"},upcomingEvents:[],reason:"Synthetic browser fixture",score:74,confidence:78,evidence:{pages:[task.url],role:[]}});}if(k===1)q.state(batch,"pause");}
q.close();
const port=3197,base="http://localhost:"+port;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{env,stdio:"inherit",windowsHide:true});
let browser;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
try{
 for(let n=0;n<60;n++){try{if((await fetch(base+"/login")).ok)break;}catch{}await pause(500);}
 browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":"/usr/bin/google-chrome"),headless:true,args:["--no-first-run","--disable-extensions","--disable-gpu"],userDataDir:path.join(dir,"chrome")});
 const page=await browser.newPage();
 await page.setRequestInterception(true);page.on("request",r=>r.url().startsWith(base)||r.url().startsWith("data:")?r.continue():r.abort());
 await page.setViewport({width:1440,height:900,deviceScaleFactor:1});await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:"light"}]);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 const check=async(s)=>{await page.waitForFunction(s,{timeout:15000});};
 const click=async text=>{const ok=await page.evaluate(t=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t);if(!b)return false;b.click();return true;},text);assert(ok,"Missing "+text);};
 const overflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Page overflow");
 const shot=async name=>{await page.screenshot({path:path.join(dir,name+".png")});console.log("Screenshot",path.join(dir,name+".png"));};
 await page.goto(base+"/login",{waitUntil:"networkidle2"});await check(()=>document.body.innerText.includes("Welcome to WarpBay"));assert(await page.$eval(".workspace-wordmark",e=>getComputedStyle(e).backgroundImage.includes("warpbay-wordmark")));await shot("login");
 await page.type('input[type=password]',env.APP_PASSWORD);await click("Sign in");await check(()=>document.body.innerText.includes("Sample exhibition research"));await check(()=>document.body.innerText.includes("Admin console"));await overflow();await check(()=>document.querySelector(".outcome-metric strong")?.textContent!=="—");assert.equal(await page.$$eval(".queue-row",rows=>rows.length),4);await page.type("input[aria-label=\"Search jobs on this page\"]","Sample exhibition");await check(()=>document.querySelectorAll(".queue-row").length===1);await click("Clear filters");await check(()=>document.querySelectorAll(".queue-row").length===4);await shot("jobs");
 await click("New job");await check(()=>document.querySelector("h1")?.textContent==="New screening job");await page.type("#website-addresses","example.org\nhttps://example.org\nhttps://another.org");await check(()=>document.body.innerText.includes("2 valid websites"));assert(await page.$eval(".focus-submit",b=>!b.disabled));await shot("new-job");
 await click("Back to jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));await page.click("[data-job-id="+JSON.stringify(id)+"]");await check(()=>document.body.innerText.includes("Example Exhibitions"));await shot("results");
 await click("View");await check(()=>!!document.querySelector('[role=dialog]'));await shot("evidence");await page.keyboard.press("Escape");await check(()=>!document.querySelector('[role=dialog]'));
 await click("Lead directory");await check(()=>!!document.querySelector("input[aria-label=\"Search directory\"]"));await page.type("input[aria-label=\"Search directory\"]","Example Exhibitions");await check(()=>document.body.innerText.includes("Example Exhibitions"));await shot("directory");await page.click(".directory-metric:nth-child(2)");await check(()=>document.querySelector('select[aria-label="Directory category"]')?.value==="confirmed");
 await click("Admin console");await check(()=>document.body.innerText.includes("Account permissions"));await shot("admin");
 await page.setViewport({width:390,height:844,deviceScaleFactor:1});await overflow();await shot("mobile-admin");
 await click("Screening jobs");await check(()=>document.body.innerText.includes("Sample exhibition research"));await overflow();await shot("mobile-jobs");
 await click("New job");await check(()=>!!document.querySelector("#website-addresses"));await overflow();await shot("mobile-new");
 await page.click('button[aria-label="Change color theme"]');await check(()=>document.documentElement.dataset.theme==="dark");await overflow();await shot("mobile-dark");
 await page.setViewport({width:1440,height:900,deviceScaleFactor:1});await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:"light"}]);await click("Lead directory");await check(()=>!!document.querySelector("input[aria-label=\"Search directory\"]"));await page.type("input[aria-label=\"Search directory\"]","Example Exhibitions");await check(()=>document.body.innerText.includes("Example Exhibitions"));await overflow();await shot("dark-directory");
 assert.deepEqual(errors,[]);console.log("UI smoke passed: login, job list, input validation, job results, evidence, directory filters, admin, responsive layout, dark theme; no live data or external scans.");
}finally{if(browser)await browser.close();server.kill();}
