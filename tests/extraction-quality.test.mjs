import assert from "node:assert/strict";
import {test} from "node:test";
import {pageEvidence,combineEvidence,mergeEventRecords} from "../lib/evidence.js";
import {evaluateEvidence,jobScan} from "../lib/jobscan.js";
import {downloadTable,extractionQuality} from "../lib/screen-shared.js";
import {cases,now,measure} from "./fixtures/extraction-cases.mjs";
for(const c of cases)test(c.name,async()=>{
 const pages=c.pages.map(p=>pageEvidence(p,{now}));
 const r=combineEvidence(pages);
 for(const [key,value] of Object.entries(c.expected))assert.equal(r.fields[key],value,key);
 for(const key of c.absent||[])assert.ok(!r.fields[key],key+" must remain blank");
 for(const [key,value] of Object.entries(c.sources||{}))assert.equal(r.sources[key],value);
 if(c.events)assert.equal(r.events.length,c.events);
 if(c.unowned){
   assert.equal(r.events.length,0);assert.notEqual((await evaluateEvidence(pages,{mode:"rules",now})).organizer,true);
 }
});
test("synthetic benchmark extracts all expected source-backed values and rejects labelled unsupported values",()=>{
 const m=measure(pageEvidence,combineEvidence);assert.equal(m.correct,m.expected);assert.equal(m.falseAttribution,0);
});
test("duplicate event merges keep field-level provenance and do not mix contradictory venue details",()=>{
 const base={name:"Trade Show",date:"2027-09-09",owned:true,timing:"upcoming",source:"https://source.test/",venue:"Hall A"};
 const merged=mergeEventRecords([base,{...base,source:"https://source.test/details",eventCity:"Pune"}])[0];
 assert.equal(merged.eventCity,"Pune");assert.equal(merged.fieldSources?.eventCity||merged.source,"https://source.test/details");
 const conflicting=mergeEventRecords([base,{...base,source:"https://source.test/other",venue:"Hall B",eventCity:"Pune"}])[0];
 assert.deepEqual([conflicting.venue,conflicting.eventCity],["Hall B","Pune"]);
});
test("missing-field states distinguish absent evidence, partial access, fields not selected and not-applicable event details",async()=>{
 const pages=[pageEvidence({url:"https://site.test/",ok:true,html:"<p>We organise exhibitions.</p>"},{now}),pageEvidence({url:"https://site.test/contact",ok:false,code:403,err:"HTTP 403",errorCategory:"http"},{now})];
 const result=await evaluateEvidence(pages,{mode:"rules",fields:["website","email","event_date"],now});
 assert.deepEqual(result.dataQuality.found,["website"]);
 assert.deepEqual(result.dataQuality.incomplete,["email"]);
 assert.deepEqual(result.dataQuality.notApplicable,["event_date"]);
 assert.ok(result.dataQuality.notRequested.includes("meta_title"));
 assert.deepEqual(result.missing,["email"]);
 const clean=extractionQuality({requested:["email"],pages:[pages[0]],fields:{}});
 assert.deepEqual(clean.notFound,["email"]);
 const table=downloadTable({job:{fields:["website","email","event_date"]},rows:[{url:"https://site.test/",status:"done",r:result}]},"all");
 assert.match(table.rows[0][table.head.indexOf("Extraction coverage")],/Incomplete crawl: Business email.*Not applicable: Event date/);
});
test("actual scanner prioritises contact pages discovered through about links without exceeding existing page cap",async()=>{
 const url="https://crawl.test/";
 const map={
   [url]: '<p>We organise exhibitions and conferences.</p><a href="/about">About us</a>'+Array.from({length:9},(_,i)=>'<a href="/events/edition-'+i+'">Upcoming events</a>').join(""),
   [url+"about"]:'<p>We organise exhibitions.</p><a href="/get-in-touch">Get in touch</a>',
   [url+"get-in-touch"]:'<main><p>Business email: office@crawl.test</p><p>Phone: +91 22 4100 9876</p></main>'
 };
 const calls=[];
 const result=await jobScan(url,{depth:2,mode:"rules",render:false,now,fetchPage:async u=>{calls.push(u);return {url:u,html:map[u]||"<p>Edition information</p>",ok:true,code:200};}});
 assert.equal(result.organizer,true);assert.equal(result.fields.email,"office@crawl.test");assert.equal(result.fieldSources.email,url+"get-in-touch");assert.equal(result.fields.phone,"+91 22 4100 9876");
 assert.ok(calls.length<=8);assert.ok(calls.every(u=>new URL(u).hostname==="crawl.test"));
});

test("explicit third-party card attribution overrides a nearby Our Events heading",()=>{
 const url="https://brand.test/";
 const p=pageEvidence({url,ok:true,html:'<meta property="og:site_name" content="Brand Events"><section><h2>Our events</h2><article><h3>Corporate Summit</h3><time datetime="2027-06-09">June</time><p>Organised by Brand Events Partners.</p><a href="/pass">Register Now</a></article></section>'},{now});
 assert.ok(p.events.length);assert.ok(p.events.every(e=>!e.owned));assert.equal(combineEvidence([p]).events.length,0);
});
