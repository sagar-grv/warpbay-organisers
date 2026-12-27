import {test} from "node:test";
import assert from "node:assert/strict";
import {createBloodRenderer,runBounded,MAX_BLOOD_INPUT} from "../lib/blood-renderer.js";
import {renderingProfile,acceptBloodEvidence} from "../lib/render-selection.js";
import {jobScan} from "../lib/jobscan.js";
const url="https://fixtures.test/",page=html=>({ok:true,code:200,url,html});
test("static content bypasses renderer and external scripts/API dependencies stay on secured fallback",()=>{
 assert.equal(renderingProfile("<p>Static</p>").staticOnly,true);
 assert.equal(renderingProfile('<script type="application/ld+json">{}</script>').staticOnly,true);
 for(const html of ['<div id=root>Loading</div><script src="/app.js"></script>','<div id=root>Loading</div><script>fetch("/api")</script>','<div id=root>Loading</div><script type=module>import("./app.js")</script>'])assert.equal(renderingProfile(html).eligible,false);
 assert.equal(renderingProfile("<div id=root>"+"Welcome ".repeat(100)+"</div><script>document.body.append('We organise exhibitions')</script>").eligible,true);
});
test("raw structured values and explicit provider role cannot be replaced by conflicting weaker rendered content",()=>{
 const schema={ "@type":"Organization",name:"Fixture Events",url,email:"owner@fixtures.test"};
 const raw=page('<meta property="og:site_name" content="Fixture Events"><script type="application/ld+json">'+JSON.stringify(schema)+'</script><p>We organise exhibitions.</p>');
 assert.equal(acceptBloodEvidence(raw,page("<p>We organise exhibitions and conferences with more information.</p>")),false);
 const provider=page("<p>We provide event software and event rentals.</p>");
 assert.equal(acceptBloodEvidence(provider,page("<p>We organise exhibitions and conferences.</p>")),false);
 assert.equal(acceptBloodEvidence(page("<p>Loading</p>"),page("<p>We organise exhibitions and conferences.</p>")),true);
 assert.equal(acceptBloodEvidence(page("<p>Loading</p>"),{...page("<p>We organise conferences.</p>"),url:"https://other.test/"}),false);
 assert.equal(acceptBloodEvidence(page("<p>Loading</p>"),page("<p>Loading</p>")),false);
});
test("denials and cross-domain redirects never invoke Blood or Chromium",async()=>{
 for(const record of [{ok:false,code:403,err:"HTTP 403"},{ok:false,code:429,err:"HTTP 429"},{ok:false,code:0,err:"robots.txt disallows"},{...page("<p>Other site</p>"),url:"https://other.test/"}]){
  let n=0;const no=async()=>{n++;return null;};
  await jobScan(url,{depth:1,mode:"rules",fetchPage:async u=>({url:u,html:"",...record}),bloodPage:no,renderPage:no});
  assert.equal(n,0);
 }
});
test("unavailable Blood falls back once only where original online rendering was warranted",async()=>{
 let b=0,c=0;
 const f=html=>jobScan(url,{depth:1,mode:"rules",fetchPage:async()=>page(html),bloodPage:async()=>{b++;return null;},renderPage:async()=>{c++;return page("<p>We organise exhibitions and conferences.</p>");}});
 const a=await f("<div id=root>Loading</div><script>document.body.innerHTML='We organise exhibitions'</script>");assert.equal(a.organizer,true);assert.equal(b,1);assert.equal(c,1);
 await f("<div id=root>"+"Welcome ".repeat(100)+"</div><script>document.body.innerHTML='We organise exhibitions'</script>");assert.equal(b,2);assert.equal(c,1);
 await f('<div id=root>Loading</div><script src="/app.js"></script>');assert.equal(b,2);assert.equal(c,2);
});
test("missing/unverified binary and oversized input fail closed before launch",async()=>{
 let calls=0;
 const r=createBloodRenderer({binary:"/not/a/real/blood",mode:"namespace",runner:async()=>{calls++;return {ok:true,stdout:"{}"};}});
 assert.equal(await r(page("x".repeat(MAX_BLOOD_INPUT+1))),null);
 assert.equal(await r(page("<p>Loading</p>")),null);assert.equal(calls,0);
});
test("process output and timeout are bounded",async()=>{
 if(process.platform!=="linux")return;
 const a=await runBounded({command:process.execPath,args:["-e","setTimeout(()=>{},10000)"]},{timeoutMs:100,maxBytes:100});
 assert.equal(a.ok,false);assert.equal(a.reason,"timeout");
 const b=await runBounded({command:process.execPath,args:["-e","console.log('x'.repeat(10000))"]},{timeoutMs:1000,maxBytes:100});
 assert.equal(b.ok,false);assert.equal(b.reason,"output limit");
});
test("actual pinned isolated renderer handles inline JS, final URL rejection and concurrency",{skip:process.env.BLOOD_READY!=="1",timeout:30000},async()=>{
 const render=createBloodRenderer();
 const result=await render(page('<p>Draft</p><script>document.querySelector("p").textContent="We organise exhibitions."</script>'));
 assert.ok(result?.html.includes("<p>We organise exhibitions.</p>"));assert.equal(result.url,url);
 const redirected=await render(page('<p>Draft</p><script>location.href="data:text/html,changed"</script>'));
 assert.equal(redirected,null);
 const first=render(page('<p>Draft</p><script>setTimeout(()=>document.querySelector("p").textContent="One",80)</script>'));
 const second=render(page('<p>Draft</p><script>setTimeout(()=>document.querySelector("p").textContent="Two",80)</script>'));
 assert.equal(await render(page("<p>Third</p>")),null);assert.ok(await first);assert.ok(await second);
});

test("worker setup is lazy, shared by eligible renders, and fails closed permanently",async()=>{
 const {createLazyWorkerBlood}=await import("../lib/worker-blood.js");let setups=0,renders=0;
 const lazy=createLazyWorkerBlood({startSetup:async()=>{setups++;return {binary:"stub",mode:"namespace"};},makeRenderer:()=>async p=>{renders++;return p;}});
 assert.equal(setups,0);
 await jobScan(url,{depth:1,mode:"rules",fetchPage:async()=>page("<p>Static organiser. We organise exhibitions.</p>"),bloodPage:lazy,renderPage:async()=>null});assert.equal(setups,0);
 await jobScan(url,{depth:1,mode:"rules",fetchPage:async()=>page('<div id=root>Loading</div><script src="/app.js"></script>'),bloodPage:lazy,renderPage:async()=>null});assert.equal(setups,0);
 await jobScan(url,{depth:1,mode:"rules",fetchPage:async()=>({url,ok:false,code:403,err:"HTTP 403"}),bloodPage:lazy,renderPage:async()=>null});assert.equal(setups,0);
 await Promise.all([lazy(page("<p>One</p>")),lazy(page("<p>Two</p>"))]);assert.equal(setups,1);assert.equal(renders,2);
 let failed=0;const unavailable=createLazyWorkerBlood({startSetup:async()=>{failed++;throw Error("offline");}});
 assert.equal(await unavailable(page("one")),null);assert.equal(await unavailable(page("two")),null);assert.equal(failed,1);
});

test("hosted worker lazy bootstrap uses a pre-staged isolated renderer",{skip:process.env.BLOOD_READY!=="1"||!process.env.RUNNER_TEMP,timeout:45000},async()=>{
 const {setupWorkerBlood}=await import("../lib/worker-blood.js");
 const config=await setupWorkerBlood(process.env.RUNNER_TEMP);
 assert.ok(config);assert.equal(config.mode,process.env.BLOOD_ISOLATION);
 const render=createBloodRenderer(config),result=await render(page('<p>Draft</p><script>document.querySelector("p").textContent="LazyReady"</script>'));
 assert.ok(result?.html.includes("<p>LazyReady</p>"));
});
