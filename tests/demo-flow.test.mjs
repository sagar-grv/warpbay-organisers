import test from "node:test";
import assert from "node:assert/strict";
import {normalize,exportRows,downloadTable,pageResults,resultQuery} from "../lib/screen-shared.js";
import {pageEvidence,combineEvidence} from "../lib/evidence.js";
import {jobScan} from "../lib/jobscan.js";
const url="https://sample.test/";
test("merge case, scheme, tracking and www duplicates and reject unsafe inputs",()=>{
  assert.deepEqual(normalize(["sample.test","HTTP://WWW.SAMPLE.TEST./?utm_source=a",url+"#x","http://127.0.0.1","file:///tmp/test","http://user:pw@example.com","https:///wrong.com","bad address"]),{urls:[url],dup:2,bad:5});
});
test("owned events retain source, city, region and date order in exports",()=>{
 const organizer={"@type":"Organization",name:"Sample Events",url};
 const location={"@type":"Place",name:"Hall A",address:{addressLocality:"Pune",addressRegion:"Maharashtra",addressCountry:{name:"India"}}};
 const entries=["2099-10-02","2099-01-10","2020-01-01"].map(date=>({"@type":"Event",organizer,location,name:"Trade Expo "+date,startDate:date}));
 const html='<script type="application/ld+json">'+JSON.stringify([organizer,...entries])+'</script><p>events@sample.test</p>';
 const {fields,sources}=combineEvidence([pageEvidence({url,ok:true,html})]);
 assert.equal(fields.event_date,"2099-01-10");
 assert.deepEqual([fields.event_city,fields.event_region,fields.event_country,sources.event_city],["Pune","Maharashtra","India",url]);
 assert.match(fields.event_history,/2020-01-01/);
 assert.equal(fields.email,"events@sample.test");
 const sheet=exportRows({job:{fields:["event_city"]},rows:[{url,status:"done",r:{fields}}]},"all");
 assert.equal(sheet.rows[0][sheet.head.indexOf("event_city")],"Pune");
});
test("denied pages fail without retry or negative classification",async()=>{
 let calls=0;
 const result=await jobScan(url,{depth:2,render:false,mode:"rules",fetchPage:async()=>{calls++;return {url,ok:false,code:403}}});
 assert.equal(calls,1);assert.equal(result.failed,true);assert.equal(result.organizer,undefined);
});

test("readable downloads, formula protection and event location search",()=>{
 const job={job:{fields:["events","event_city","email"]},rows:[{url,status:"done",r:{organizer:null,fields:{event_city:"Pune",email:"=unsafe"},missing:["phone"],evidence:{pages:[url],role:[{role:"provider",excerpt:"Business services",url}]},upcomingEvents:[{name:"Summit",venue:"Hall A"},{name:"Expo",venue:"Hall B"}]}}]};
 assert.equal(pageResults(job,resultQuery(new URLSearchParams("geo=pune"))).totalMatching,1);
 const {head,rows}=downloadTable(job,"all");
 const row=Object.fromEntries(head.map((key,i)=>[key,rows[0][i]]));
 assert.equal(row.Classification,"Needs review");
 assert.match(row["Upcoming events"],/Summit.*Hall A\nExpo.*Hall B/);
 assert.equal(row["Missing fields"],"Business phone");
 assert.equal(row["Business email"],"'=unsafe");
 assert.match(row["Supporting evidence"],/Business services/);
});
import {screenCrawl} from "../lib/screen-crawl.js";
import {classifyRole} from "../lib/decide.js";
const phrases=["Upcoming Events","Events","Get Your Pass","Register Now","Visit Website","Book Your Pass","Event Calendar","Book Your Spot"];
test("event buttons alone cannot verify a directory",()=>{
 const page=pageEvidence({ok:true,url,html:"<title>Event directory</title><body>"+phrases.join(" ")+"</body>"});
 assert.notEqual(classifyRole([page]).organizer,true);
});
test("each event link can lead to first-party evidence",async()=>{
 await Promise.all(phrases.map(async(label,i)=>{
   const origin="https://sample"+i+".test/";
   const result=await screenCrawl(origin,{depth:2,renderEnabled:false,fetchPage:async u=>({ok:true,url:u,html:u===origin?'<a href="/go">'+label+"</a>":"<h1>We organise exhibitions</h1>"})});
   assert.ok(result.pages.some(p=>p.url===origin+"go"),label);
 }));
});
test("a dated owned card keeps the official website instead of a registration path",()=>{
 const p=pageEvidence({ok:true,url,html:'<h2>Our events</h2><article><h3>Industry Trade Show</h3><time datetime="2099-04-08">April</time><a href="/buy">Book Your Pass</a><a href="/show">Visit Website</a></article>'});
 assert.equal(p.events.at(-1).website,url+"show");
});
test("labelled legal and contact fields do not confer event ownership",()=>{
 const contact=pageEvidence({url:url+"contact-us",ok:true,html:"<p>Pune</p><p>Address: 20 Test Road, Pune 411001</p><p>+91-0000000000</p><p>Email: [email protected]</p>"});
 const legal=pageEvidence({url:url+"terms-of-service",ok:true,html:"<p>Company Name: Example Labs Private Limited</p><p>Company Address: 20 Test Road, Pune 411001, India</p>"});
 const {fields}=combineEvidence([contact,legal]);
 assert.equal(fields.company,"Example Labs Private Limited");
 assert.equal(fields.city,"Pune");assert.equal(fields.country,"India");
 assert.ok(!fields.phone); // An all-zero placeholder is not a business phone.assert.ok(!fields.email);
 assert.notEqual(classifyRole([contact,legal]).organizer,true);
});
test("dated registration cards preserve event discovery without assigning ownership",async()=>{
 const p=pageEvidence({url,ok:true,html:'<title>Event listing</title><article><h3>Technology Summit</h3><time datetime="2099-05-02">May</time><a href="/register">Register Now</a></article>'});
 const result=await jobScan(url,{depth:1,render:false,mode:"rules",fetchPage:async()=>({url,ok:true,html:'<title>Event listing</title><article><h3>Technology Summit</h3><time datetime="2099-05-02">May</time><a href="/register">Register Now</a></article>'})});
 assert.equal(p.events[0].owned,false);
 assert.equal(result.discoveredEvents[0].ownershipVerified,false);
 assert.notEqual(result.organizer,true);
});

test('unverified event discovery is exported separately from verified organiser ownership',()=>{
 const result={job:{fields:['company']},rows:[{url,status:'done',r:{organizer:null,fields:{company:'Sample'},discoveredEvents:[{name:'Technology Summit',date:'2099-05-02',ownershipVerified:false,source:url}]}}]};
 const table=downloadTable(result,'unverified');const column=table.head.indexOf('Discovered events (ownership status)');
 assert.ok(column>=0);assert.match(table.rows[0][column],/Technology Summit.*Organiser ownership needs review/);
 assert.equal(downloadTable(result,'organizers').rows.length,0);
});
