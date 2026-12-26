import test from "node:test";
import assert from "node:assert/strict";
import {buildCatalog,domainKey,catalogQuery,catalogPage,filterCatalog,catalogTable,readCatalogObservations} from "../lib/lead-catalog.js";
import {openQueue} from "../lib/screen-queue.js";
const now=Date.parse("2026-12-24T10:00:00Z");
const at="2026-12-22T10:00:00Z";
const contact={fields:{email:"team@example.com",company:"Example Events",city:"Pune"},fieldSources:{email:"https://example.com/contact"}};
const obs=(id,organizer,extra={},date=at,url="https://example.com/")=>({jobId:id,jobName:id,jobAt:date,at:date,url,status:"done",r:{organizer,...extra}});
const catalog=rows=>buildCatalog(rows,{now});

test("directory deduplicates protocols, www and paths but preserves distinct subdomains",()=>{
 assert.equal(domainKey("http://www.Example.com/path?x=1"),"example.com");
 const leads=catalog([obs("A",true,contact),obs("B",true,contact,"2026-12-23T00:00:00Z","http://www.example.com/events"),obs("C",true,contact,at,"https://different.example.com/")]);
 assert.equal(leads.length,2);const main=leads.find(l=>l.domain==="example.com");assert.equal(main.observations,2);assert.equal(main.jobId,"B");
});
test("newer unresolved scan supersedes stale automated positive without fabricating a lead",()=>{
 const [l]=catalog([obs("old",true,contact),obs("new",null,{},"2026-12-23T00:00:00Z")]);
 assert.equal(l.decision,"review");assert.equal(l.ready,false);assert.equal(l.fields.email,undefined);
});
test("contradictory automatic verdicts are never readiness-qualified",()=>{
 const [l]=catalog([obs("old",false),obs("new",true,contact,"2026-12-23T00:00:00Z")]);
 assert.equal(l.conflict,true);assert.equal(l.ready,false);assert.match(l.nextAction,/Resolve/);
});
test("explicit user review resolves older conflicts, but not later contradictory jobs",()=>{
 const human=obs("human",true,{...contact,engine:"human",reviewedAt:"2026-12-23T12:00:00Z"},at);
 human.at="2026-12-24T09:00:00Z"; // stage or metadata update must NOT change review time
 const [clean]=catalog([human,obs("earlier",false,{},"2026-12-23T00:00:00Z")]);
 assert.equal(clean.manual,true);assert.equal(clean.ready,true);
 const [conflict]=catalog([human,obs("later",false,{},"2026-12-24T00:00:00Z")]);
 assert.equal(conflict.manual,true);assert.equal(conflict.conflict,true);assert.equal(conflict.ready,false);
});
test("keyword-qualified non-organisers are discoverable but not actionable",()=>{
 const k={matched:true,matches:[{keyword:"Register Now",source:"https://example.com/event",excerpt:"Register Now"}]};
 const leads=catalog([obs("a",false,{...contact,keywordQualification:k})]);
 const q=catalogQuery(new URLSearchParams("category=keyword&search=register"));
 assert.equal(filterCatalog(leads,q).length,1);assert.equal(leads[0].ready,false);
 assert.equal(filterCatalog(leads,catalogQuery(new URLSearchParams("category=ready"))).length,0);
});
test("readiness requires same-observation source contact and fresh job evidence",()=>{
 assert.equal(catalog([obs("a",true,{fields:{email:"team@example.com"}})])[0].ready,false);
 assert.equal(catalog([obs("a",true,contact,"2026-01-01T00:00:00Z")])[0].ready,false);
 assert.equal(catalog([obs("a",true,contact)])[0].ready,true);
});
test("upcoming dates are recalculated, incomplete and past dates excluded",()=>{
 const events=["2026-12-22","2027","2027-02-16T11:20:00+05:30","22 July 2027","2027-02-30"].map((date,i)=>({name:"Event "+i,date,source:"https://example.com/events",timing:"upcoming",owned:true}));
 const [l]=catalog([obs("a",true,{...contact,discoveredEvents:events})]);
 assert.deepEqual(l.upcoming.map(e=>e.date),["2027-02-16T11:20:00+05:30","22 July 2027"]);
 assert.equal(catalog([obs("a",false,{discoveredEvents:events})])[0].upcoming[0].ownershipVerified,false);
});
test("exports share the directory's filters and neutralize spreadsheet formula injection",()=>{
 const leads=catalog([obs("a",true,{...contact,fields:{...contact.fields,company:"=HYPERLINK(1)"}})]);
 const table=catalogTable(leads);assert.equal(table.rows[0][1],"'=HYPERLINK(1)");
 assert.equal(table.head.length,table.rows[0].length);
 const page=catalogPage(leads,catalogQuery(new URLSearchParams("category=ready&page=200")));
 assert.equal(page.page,0);assert.equal(page.summary.ready,1);assert.equal(page.total,1);
});
test("SQLite fallback excludes hidden jobs and unfinished or failed tasks",async()=>{
 const q=openQueue(":memory:");
 try{
  const make=urls=>q.create({name:"test",depth:1,conditions:"",fields:[],mode:"rules",urls});
  const hidden=make(["https://hidden.example.com/"]),visible=make(["https://example.com/","https://queued.example.com/"]);
  const [h]=q.claim(1,hidden);q.finish(h,{organizer:true});q.state(hidden,"hide");
  const [v]=q.claim(1,visible);q.finish(v,{organizer:true,...contact});
  const rows=await readCatalogObservations(q);assert.equal(rows.length,1);assert.equal(rows[0].jobId,visible);
 }finally{q.close();}
});
test("latest explicit stage survives a rescan and gives follow-up guidance",()=>{
 const old=obs("old",true,{...contact,stage:"Contacted",stageUpdatedAt:"2026-12-22T12:00:00Z"});
 const latest=obs("latest",true,contact,"2026-12-23T00:00:00Z");
 const [l]=catalog([old,latest]);assert.equal(l.jobId,"latest");assert.equal(l.stage,"Contacted");assert.equal(l.stageJobId,"old");assert.match(l.nextAction,/previous outreach/);
 latest.r.stage="New";latest.r.stageUpdatedAt="2026-12-24T00:00:00Z";
 assert.equal(catalog([old,latest])[0].stage,"New");
});
test("previously contacted stage survives a later ownership downgrade and reconfirmation",()=>{
 const reviewed=obs("human",false,{engine:"human",stage:"Contacted",stageUpdatedAt:"2026-12-22T12:00:00Z",reviewedAt:"2026-12-23T10:00:00Z"});
 const confirmed=obs("confirmed",true,{...contact,engine:"human",reviewedAt:"2026-12-24T00:00:00Z"},"2026-12-23T00:00:00Z");
 const [l]=catalog([reviewed,confirmed]);assert.equal(l.stage,"Contacted");assert.equal(l.ready,false);
});

test("cancelled and postponed records with future dates do not re-enter directory upcoming list",()=>{
 const events=["EventCancelled","EventPostponed"].map((eventStatus,i)=>({name:"Expo "+i,date:"2099-01-01",source:"https://example.com/",eventStatus,owned:true,timing:"upcoming"}));
 assert.equal(catalog([obs("cancelled",true,{...contact,discoveredEvents:events})])[0].upcoming.length,0);
});
