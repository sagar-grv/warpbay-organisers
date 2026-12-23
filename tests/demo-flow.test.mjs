import test from "node:test";
import assert from "node:assert/strict";
import {normalize,exportRows} from "../lib/screen-shared.js";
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
