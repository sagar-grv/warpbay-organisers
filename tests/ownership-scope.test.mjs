import {test} from "node:test";
import assert from "node:assert/strict";
import {pageEvidence} from "../lib/evidence.js";
import {evaluateEvidence,jobScan} from "../lib/jobscan.js";
import {classifyRole,decide,RULESET_VERSION} from "../lib/decide.js";
import {pinnedDohLookup,resolvePublic} from "../lib/scrape.js";
import {ownershipCases} from "./fixtures/ownership-scope-cases.mjs";
for(const c of ownershipCases)test(c.name,async()=>{
 const pages=c.pages.map(p=>pageEvidence(p));
 const result=await evaluateEvidence(pages,{mode:"rules"});
 assert.equal(result.organizer,c.expected);
 assert.equal(result.ruleset,RULESET_VERSION);
 if(c.name.includes("Keyword")||c.name.includes("Editorial")||c.name.includes("testimonial")||c.name.includes("CTA-only"))assert.equal(result.keywordQualification.matched,true);
});
test("actual scanner uses scoped first-party evidence while retaining keyword qualification",async()=>{
 const url="https://quotes.test/";
 const html="<title>Example</title><section class='testimonials'><blockquote>We organise technology conferences. Register Now.</blockquote></section>";
 const calls=[];
 const result=await jobScan(url,{depth:1,render:false,mode:"rules",fetchPage:async u=>{calls.push(u);return {url:u,ok:true,code:200,html};}});
 assert.deepEqual(calls,[url]);assert.equal(result.organizer,null);assert.equal(result.keywordQualification.matched,true);
 assert.ok(result.pageEvidence[0].text.includes("We organise technology conferences"));
 assert.ok(result.pageEvidence[0].ownershipExcluded.length);
 const ai=await decide({pages:result.pageEvidence,mode:"ai",aiFn:async()=>({organizer:true,quote:"We organise technology conferences",reason:"quote"})});
 assert.notEqual(ai.organizer,true);
});
test("explicit own-event attribution on an editorial page is not suppressed",()=>{
 const page=pageEvidence({url:"https://northstar.test/blog/conference-2027",ok:true,code:200,html:'<title>Northstar Events News</title><meta property="og:site_name" content="Northstar Events"><p>Northstar Events hosts conferences and trade shows.</p>'});
 assert.equal(classifyRole([page]).organizer,true);
});
test("DNS pin lookup is asynchronous, restricted to the approved host and IPv4",async()=>{
 let synchronous=true;
 const answer=new Promise((resolve,reject)=>pinnedDohLookup("cloudflare-dns.com",{all:true},(error,records)=>{try{assert.equal(synchronous,false);if(error)reject(error);else resolve(records);}catch(e){reject(e);}}));
 synchronous=false;assert.deepEqual(await answer,[{address:"1.1.1.1",family:4}]);
 await assert.rejects(new Promise((resolve,reject)=>pinnedDohLookup("private.invalid",{},(error,value)=>error?reject(error):resolve(value))),/Unexpected DNS-over-HTTPS host/);
 const error=Object.assign(new Error("resolver unavailable"),{code:"ENOTFOUND"});
 await assert.rejects(resolvePublic("fixture.invalid",{lookup:async()=>{throw error;},direct:async()=>[],doh:async()=>{throw Object.assign(new Error("network unreachable"),{code:"ENETUNREACH"});}}),error=>error.code==="EAI_AGAIN");
});
test("crawl failure remains technical failure and never becomes negative ownership",async()=>{
 const result=await jobScan("https://network.test/",{depth:1,mode:"rules",render:false,fetchPage:async url=>({url,ok:false,code:0,err:"DNS resolution unavailable (local and HTTPS resolvers failed)"})});
 assert.equal(result.failed,true);assert.equal(result.organizer,undefined);assert.equal(result.errorCategory,"dns");
});
test("testimonial event cards and metadata cannot bypass scoped role matching",async()=>{
 const url="https://quotes.test/";
 const html='<title>Example</title><meta property="og:site_name" content="Example"><section class="testimonials"><h2>Our Events</h2><article><h3>Manufacturing Summit</h3><time datetime="2099-01-01">January</time><a href="/register">Register Now</a></article><script type="application/ld+json">'+JSON.stringify({"@type":"Event",name:"Technology Expo",startDate:"2099-01-02",organizer:{"@type":"Organization",name:"Example",url}})+'</script></section>';
 const result=await jobScan(url,{depth:1,render:false,mode:"rules",fetchPage:async u=>({url:u,ok:true,code:200,html})});
 assert.equal(result.organizer,null);assert.equal(result.keywordQualification.matched,true);assert.ok(result.discoveredEvents.every(e=>!e.ownershipVerified));assert.equal(result.upcomingEvents.length,0);
});
