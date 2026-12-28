import assert from "node:assert/strict";
import {test} from "node:test";
import {normalize,exportRows,resultQuery,pageResults,RESULT_PAGE_SIZE} from "../lib/screen-shared.js";
import {classifyRole,decide} from "../lib/decide.js";
import {pageEvidence,combineEvidence,eventCategory} from "../lib/evidence.js";
import {jobScan,evaluateEvidence} from "../lib/jobscan.js";
import {openQueue} from "../lib/screen-queue.js";
import {volumeScore} from "../lib/qualify.js";
import {publicDnsRecords,resolvePublic,scanOne} from "../lib/scrape.js";
import {dataWorksheets} from "../lib/screen-import.js";
import * as XLSX from "xlsx";
import {readFileSync,existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const site="https://organiser.test/";
const org={ "@type":"Organization",name:"Example Org",url:site,email:"hello@organiser.test",telephone:"+91 1234567890",address:{streetAddress:"123 Main road",addressLocality:"Mumbai",addressRegion:"Maharashtra",addressCountry:"India"} };
const event=(name,startDate)=>({"@type":"Event",name,startDate,organizer:{name:"Example Org",url:site},location:{name:"Grand Hotel",address:{addressLocality:"Delhi"}}});
const html=`<title>Example Org</title><script type="application/ld+json">${JSON.stringify({"@graph":[org,event("CIO Summit & Awards","2099-11-10"),event("India Trade Show","2099-12-10"),{...event("Others Expo","2099-12-20"),organizer:{name:"Different company",url:"https://different.test"}}]})}</script><body>We organise conferences and trade shows. Venue: Expo Centre. <a href="/contact">Contact</a><a href="https://thirdparty.test/event">Linked event</a></body>`;
const make=(url,html)=>({url,html,ok:true,code:200});
test("normalization deduplicates whole upload by domain, rejects invalid and credential URL",()=>{
  const r=normalize(["organiser.test","https://www.organiser.test/path?x=4","http://another.test","http://127.0.0.1","https://a:b@site.test","bad"]);
  assert.equal(r.urls.length,2);assert.equal(r.dup,1);assert.equal(r.bad,3);
});
test("DNS resolver fallback recovers public records when local and direct DNS fail",async()=>{
  const missing=Object.assign(new Error("resolver unavailable"),{code:"ENOTFOUND"});let dohCalls=0;
  const records=await resolvePublic("active.example",{lookup:async()=>{throw missing;},direct:async()=>[],doh:async()=>{dohCalls++;return {records:[{address:"93.184.216.34",family:4}],nxdomain:false};}});
  assert.equal(dohCalls,1);assert.deepEqual(records,[{address:"93.184.216.34",family:4}]);
});
test("DNS fallback rejects private answers and only reports a missing domain after authoritative NXDOMAIN",async()=>{
  const missing=Object.assign(new Error("resolver unavailable"),{code:"ENOTFOUND"});
  await assert.rejects(resolvePublic("private.example",{lookup:async()=>{throw missing;},direct:async()=>[],doh:async()=>({records:[{address:"192.168.1.4",family:4}],nxdomain:false})}),/Blocked address/);
  await assert.rejects(resolvePublic("unknown.example",{lookup:async()=>{throw missing;},direct:async()=>[],doh:async()=>({records:[],nxdomain:true})}),error=>error.code==="ENOTFOUND"&&/Domain not found/.test(error.message));
  await assert.rejects(resolvePublic("unknown.example",{lookup:async()=>{throw missing;},direct:async()=>[],doh:async()=>{throw new Error("resolver connection failed");}}),error=>error.code==="EAI_AGAIN"&&/unavailable/.test(error.message));
});
test("fake-IP DNS answers verified via HTTPS DNS, private answers still blocked",async()=>{
  const fake=[{address:"198.18.113.78",family:4}];
  const records=await resolvePublic("fakeip.example",{lookup:async()=>fake,direct:async()=>fake,doh:async()=>({records:[{address:"93.184.216.34",family:4}],nxdomain:false})});
  assert.deepEqual(records,[{address:"93.184.216.34",family:4}]);
  await assert.rejects(resolvePublic("fakeip2.example",{lookup:async()=>fake,direct:async()=>fake,doh:async()=>({records:[{address:"10.0.0.5",family:4}],nxdomain:false})}),/Blocked address/);
  await assert.rejects(resolvePublic("lan.example",{lookup:async()=>[{address:"192.168.1.4",family:4}],direct:async()=>[],doh:async()=>({records:[{address:"93.184.216.34",family:4}],nxdomain:false})}),/Blocked address/);
});
test("role uses explicit evidence, keeps venue mentions and conflicting roles separate",()=>{
  assert.equal(classifyRole([{url:site,text:"We organise conferences at the exhibition centre"}]).organizer,true);
  assert.equal(classifyRole([{url:site,text:"We provide event software and event rentals"}]).organizer,false);
  assert.equal(classifyRole([{url:site,text:"Venue: Grand Hotel. Sponsors and exhibitors"}]).organizer,null);
  assert.equal(classifyRole([{url:site,text:"We organise conferences. We provide event software"}]).organizer,null);
  assert.equal(classifyRole([{external:true,url:site,text:"We run exhibitions"}]).organizer,null);
});
test("categories preserve awards and all explicitly identified event types",()=>{
  assert.deepEqual(eventCategory("CIO Select Awards"),["Awards Event"]);
  assert.deepEqual(eventCategory("CIO Summit & Awards"),["Summit","Awards Event"]);
});
test("structured factual fields, contact domain, multiple owned events, office/event location",()=>{
  const p=pageEvidence(make(site,html));
  const r=combineEvidence([p]);
  assert.equal(r.fields.company,"Example Org");assert.equal(r.fields.email,"hello@organiser.test");assert.equal(r.fields.phone,"+91 1234567890");assert.equal(r.fields.city,"Mumbai");
  assert.equal(r.events.length,2);assert.equal(r.events[0].eventCity,"Delhi");assert.equal(r.fields.organiser,"Example Org");
  assert.equal(r.upcoming.length,2);assert.equal(r.fields.domain_match,"Website domain matching");
});
test("missing contacts don't affect role and no fabricated dates",async()=>{
  const p=pageEvidence(make(site,"<h1>We organise exhibitions</h1>"));
  const r=await evaluateEvidence([p],{mode:"rules",fields:["email","phone"]});
  assert.equal(r.organizer,true);assert.deepEqual(r.missing,["email","phone"]);
});
test("AI quote validation, mode and failure",async()=>{
  const pages=[{url:site,text:"We organise exhibitions"}];
  let calls=0;const aiFn=async()=>{calls++;return {organizer:true,quote:"We organise exhibitions",reason:"explicit"};};
  assert.equal((await decide({pages,aiFn,mode:"hybrid"})).organizer,true);assert.equal(calls,0);
  assert.equal((await decide({pages,aiFn,mode:"ai"})).organizer,true);assert.equal(calls,1);
  assert.equal((await decide({pages,aiFn:async()=>({organizer:true,quote:"invented"}),mode:"ai"})).organizer,null);
});
test("depth 1, 2, 3 restrict request scope and evidence",async()=>{
  const called=[];
  const fetchPage=async u=>{called.push(u);return make(u,u===site?html:u.includes("thirdparty")?"<body>We organise exhibitions <a href='/blocked-subpage'>more</a></body>":"<footer><a href='mailto:contact@organiser.test'>Email</a></footer>");};
  const d1=await jobScan(site+"arbitrary",{depth:1,mode:"rules",fetchPage,render:false});
  assert.deepEqual(called,[site]);assert.equal(d1.organizer,true);
  called.length=0;await jobScan(site,{depth:2,mode:"rules",fetchPage,render:false});
  assert.deepEqual(called,[site,site+"contact"]);
  called.length=0;const d3=await jobScan(site,{depth:3,mode:"rules",fetchPage,render:false});
  assert.deepEqual(called,[site,site+"contact","https://thirdparty.test/"]);assert.equal(d3.pageEvidence.filter(p=>p.external).length,1);
});
test("queue claims are exclusive, expiry fences stale writes, retry delay and independent jobs",()=>{
  const q=openQueue(":memory:"), j={name:"test",depth:1,conditions:"",mode:"rules",fields:["email"],urls:[site]};
  const a=q.create(j),b=q.create(j);
  const [t]=q.claim(1,a,1000);assert.equal(q.claim(1,a,1000).length,0);
  const [newer]=q.claim(1,a,181001);assert.equal(newer.attempts,2);
  assert.equal(q.finish(t,{organizer:true},181002),false);
  assert.equal(q.finish(newer,{failed:true,error:"timeout"},181002),true);
  assert.equal(q.claim(1,a,181003).length,0);
  const [final]=q.claim(1,a,185003);assert.equal(q.finish(final,{organizer:true,fields:{email:"x@site.test"},pageEvidence:[{url:site,hash:"abc",external:false,text:"We organise exhibitions"}]},185004),true);
  assert.equal(q.finish(final,{organizer:false},185005),false);
  assert.equal(q.read(a).counts.organizer,1);assert.equal(q.read(b).counts.waiting,1);
  assert.equal(q.evidence(a,site)[0].hash,"abc");
  assert.equal(q.review(a,site,null,"Needs review"),true);assert.equal(q.read(a).counts.unverified,1);
  assert.equal(exportRows(q.read(a),"unverified").rows.length,1);
  assert.equal(q.state(b,"pause"),true);assert.equal(q.claim(1,b).length,0);assert.equal(q.state(b,"resume"),true);
  const [running]=q.claim(1,b);assert.equal(q.state(b,"cancel"),true);assert.equal(q.finish(running,{organizer:true}),false);q.close();
});
test("score and complete export",()=>{
  assert.deepEqual(volumeScore({upcomingCount:1,eventPages:1,events:[{date:"2099",venue:"Hotel"}],ok:1,total:1}),{score:66,parts:{upcoming:8,eventPages:8,details:25,links:25}});
  const r=exportRows({job:{fields:["email"]},rows:[{url:site,status:"done",r:{organizer:false,fields:{email:"=bad"}}},{url:site+"2",status:"failed",error:"timeout"}]},"all");
  assert.equal(r.rows.length,2);assert.equal(r.rows[0][2],"'=bad");
});
test("actual workbook and CSV readable",{skip:!existsSync("data/ICP.xlsx")||!existsSync("data/ICP - Clean Data.csv")},()=>{
  const wb=XLSX.read(readFileSync("data/ICP.xlsx"));
  assert.equal(wb.SheetNames.length,3);
  const clean=XLSX.read(readFileSync("data/ICP - Clean Data.csv"));
  assert.equal(XLSX.utils.sheet_to_json(clean.Sheets[clean.SheetNames[0]],{header:1}).length,337);
});


test("10,000 URL job and two independent connections have unique claims",()=>{
  const dir=mkdtempSync(join(tmpdir(),"wb-screen-")), path=join(dir,"queue.sqlite");
  const a=openQueue(path),b=openQueue(path);
  try {
    const inputs=Array.from({length:10000},(_,i)=>"site"+i+".test");
    const urls=normalize(inputs.concat(inputs.slice(0,5))).urls;
    assert.equal(urls.length,10000);
    const id=a.create({name:"large",depth:1,conditions:"",mode:"rules",fields:[],urls});
    const first=a.claim(10,id),second=b.claim(10,id);
    assert.equal(new Set([...first,...second].map(t=>t.url)).size,20);
    assert.equal(b.read(id).rows.length,10000);
    assert.equal(a.finish(first[0],{organizer:true,fields:{},evidence:{role:[]}}),true);
    const original=b.read(id).rows.find(r=>r.url===first[0].url);
    assert.equal(b.saveEvaluation(id,original.url,original.at,{...original.r,organizer:null}),true);
    assert.equal(a.read(id).counts.unverified,1);
  }finally{a.close();b.close();rmSync(dir,{recursive:true,force:true});}
});

test("full textual event dates distinguish past and future within the same year",()=>{
  const date=new Date("2026-12-21T12:00:00Z");
  const metadata={"@graph":[org,event("Future Summit","23 December 2026"),event("Past Summit","20 December 2026")]};
  const p=pageEvidence(make(site,"<script type=\"application/ld+json\">"+JSON.stringify(metadata)+"</script>"),{now:date});
  assert.equal(p.events[0].timing,"upcoming");assert.equal(p.events[1].timing,"past");
});

test("self-owned dated event portfolio provides organiser evidence without a guessed company",()=>{
 const page=pageEvidence(make(site,'<h2>Our events</h2><article class="event-card"><h3>International Trade Show</h3><time datetime="2099-04-08">8 April 2099</time><span class="venue">Exhibition Centre</span></article>'),{now:new Date("2026-12-21")});
 const result=combineEvidence([page]);
 assert.equal(classifyRole([page]).organizer,true);
 assert.equal(result.fields.company,undefined);
 assert.equal(result.fields.event,"International Trade Show");
 assert.equal(result.fields.event_venue,"Exhibition Centre");
 assert.equal(result.sources.event_date,site);
 assert.equal(result.upcoming.length,1);
});
test("provider positioning and third-party listings do not establish organiser ownership",()=>{
 const provider=pageEvidence(make(site,"<p>Our platform helps event organisers.</p><p>Software for organising exhibitions.</p>"));
 assert.equal(classifyRole([provider]).organizer,false);
 const listing=pageEvidence(make(site,'<h2>Upcoming events</h2><article><h3>International Expo</h3><time datetime="2099-01-01">1 Jan 2099</time></article>'));
 assert.equal(combineEvidence([listing]).upcoming.length,0);
 assert.equal(classifyRole([listing]).organizer,null);
});
test("structured organizer references and multiple organizers resolve to the site owner",()=>{
 const owner={...org,"@id":site+"#organisation"};
 const metadata={"@graph":[owner,{"@type":"Organization","@id":"https://unrelated.test/#org","name":"Unrelated","url":"https://unrelated.test/"},{"@type":"Event","name":"Packaging Trade Show","startDate":"2099-06-01","organizer":[{"@id":"https://unrelated.test/#org"},{"@id":"#organisation"}],"url":"/events/packaging"}]};
 const page=pageEvidence(make(site,'<script type="application/ld+json">'+JSON.stringify(metadata)+'</script>'));
 const result=combineEvidence([page]);
 assert.equal(result.events[0].organizer,"Example Org");
 assert.equal(result.events[0].website,site+"events/packaging");
 assert.equal(classifyRole([page]).organizer,true);
});
test("invalid DNS labels are rejected and legitimate international domains accepted",()=>{
 const normalized=normalize(["example..com","-bad.test","ok.test","https://bücher.de/"]);
 assert.equal(normalized.bad,2);
 assert.equal(normalized.urls.length,2);
});
test("result filters and pagination preserve total counts and independent review categories",()=>{
 const rows=Array.from({length:70},(_,i)=>({url:"https://site"+i+".test/",status:i===68?"failed":"done",r:{organizer:i===69?null:i%2===0,fields:{company:"Example "+i,email:i%3===0?"hello@site.test":""},score:i,confidence:85,upcomingEvents:i%5===0?[{name:"Expo"}]:[]}}));
 const job={job:{total:rows.length},rows,counts:{organizer:34,notOrganizer:34,unverified:1,failed:1,waiting:0,cancelled:0}};
 const first=pageResults(job,resultQuery(new URLSearchParams({view:"results",resultPage:"0"})));
 assert.equal(first.rows.length,RESULT_PAGE_SIZE);assert.equal(first.totalMatching,70);assert.deepEqual(first.counts,job.counts);
 const review=pageResults(job,resultQuery(new URLSearchParams({view:"review",resultPage:"0"})));
 assert.equal(review.totalMatching,2);
 const filtered=pageResults(job,resultQuery(new URLSearchParams({view:"sales",resultPage:"12",contacts:"true",minScore:"30"})));
 assert.ok(filtered.rows.every(r=>r.r.organizer&&r.r.fields.email&&r.r.score>=30));assert.equal(filtered.page,0);
});

test("DNS64 answers allow matching public IPv4 and keep private or unsupported addresses blocked",()=>{
  const v4=(address)=>({address,family:4}),v6=(address)=>({address,family:6});
  const publicAddress=v4("35.214.63.206"),translation=v6("64:ff9b::23d6:3fce");
  assert.deepEqual(publicDnsRecords([translation,publicAddress]),[publicAddress]);
  assert.deepEqual(publicDnsRecords([v6("2606:4700::1111"),publicAddress]),[v6("2606:4700::1111"),publicAddress]);
  assert.throws(()=>publicDnsRecords([translation]),/Blocked address/);
  assert.deepEqual(publicDnsRecords([translation,v4("1.2.3.4")]),[v4("1.2.3.4")]);
  assert.throws(()=>publicDnsRecords([publicAddress,v6("64:ff9b::a00:1")]),/Blocked address/);
  assert.throws(()=>publicDnsRecords([publicAddress,translation,v4("127.0.0.1")]),/Blocked address/);
  assert.throws(()=>publicDnsRecords([v6("64:ff9b::a00:1"),v4("10.0.0.1")]),/Blocked address/);
  assert.throws(()=>publicDnsRecords([publicAddress,v6("::ffff:127.0.0.1")]),/Blocked address/);
});

test("a branded event homepage can explicitly identify itself as the host",async()=>{
  const home=pageEvidence(make(site,"<title>Example Events | Technology Conference</title><body>Thanks for the fantastic event hosted by Example Events. We learned a lot.</body>"));
  const result=await evaluateEvidence([home],{mode:"rules"});
  assert.equal(result.organizer,true);
  assert.equal(result.fields.organiser,"Example Events");
  assert.equal(result.fieldSources.organiser,site);
  assert.equal(result.fields.event_category,"Conference");
  const other=pageEvidence(make(site,"<title>Example Events | Technology Conference</title><body>The event hosted by Another Organisation was excellent.</body>"));
  assert.equal((await evaluateEvidence([other],{mode:"rules"})).organizer,null);
  const report=pageEvidence(make(site,"<title>Media Outlet | Technology Conference</title><body>At the event hosted by Another Organisation, Media Outlet provided coverage.</body>"));
  assert.equal((await evaluateEvidence([report],{mode:"rules"})).organizer,null);
});

test("a failed homepage can recover on a canonical alias, while access restrictions and foreign redirects stay separate",async()=>{
  const calls=[];
  const fetchPage=async url=>{calls.push(url);return url===site?{ok:false,url,code:0,err:"Domain not found (DNS)"}:make(url,"<body>We organise exhibitions</body>");};
  const recovered=await jobScan(site,{mode:"rules",fetchPage,render:false});
  assert.equal(recovered.organizer,true);assert.equal(calls.length,2);assert.equal(new URL(calls[1]).hostname,"www.organiser.test");
  let count=0;const denied=await jobScan(site,{mode:"rules",fetchPage:async url=>{count++;return {ok:false,url,code:403,err:"HTTP 403"};},render:false});
  assert.equal(denied.failed,true);assert.equal(count,1);
  const redirected=await jobScan(site,{mode:"rules",fetchPage:async()=>make("https://someone-else.test/","<body>We organise exhibitions</body>"),render:false});
  assert.equal(redirected.organizer,null);assert.equal(redirected.pageEvidence[0].external,true);
});
test("a transient homepage failure retries once on the same origin before fallback",async()=>{
  const calls=[];
  const fetchPage=async url=>{calls.push(url);return calls.length===1?{ok:false,url,code:0,err:"socket reset"}:make(url,"<body>We organise exhibitions</body>");};
  const recovered=await jobScan(site,{mode:"rules",fetchPage,render:false});
  assert.equal(recovered.organizer,true);assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);
});
test("HTTP 408 gets one same-origin retry while rate limiting stays untouched",async()=>{
  let calls=0;
  const recovered=await jobScan(site,{mode:"rules",fetchPage:async url=>++calls===1?{ok:false,url,code:408,err:"HTTP 408"}:make(url,"<body>We organise exhibitions</body>"),render:false});
  assert.equal(recovered.organizer,true);assert.equal(calls,2);
  calls=0;
  const limited=await jobScan(site,{mode:"rules",fetchPage:async url=>{calls++;return {ok:false,url,code:429,err:"HTTP 429"};},render:false});
  assert.equal(limited.failed,true);assert.equal(calls,1);
});
test("a first-party conference edition and registration evidence capture an upcoming event",async()=>{
  const page=pageEvidence(make(site,"<title>Example Technology Summit 2099 | 12 May</title><body>Register now. Become a sponsor. Meet technology leaders.</body>"));
  const result=await evaluateEvidence([page],{mode:"rules",now:new Date("2026-12-21")});
  assert.equal(result.organizer,true);assert.equal(result.upcomingEvents[0].date,"12 May 2099");assert.equal(result.fields.event_category,"Summit");
  const provider=pageEvidence(make(site,"<title>Exhibition stall design and fabrication company</title><body>We build client booths for conferences.</body>"));
  assert.equal((await evaluateEvidence([provider],{mode:"rules"})).organizer,false);
});
test("workbook detection prefers website URLs over social links and excludes an empty format example",()=>{
  const sheets={Mixed:[["URL","Other"],["https://first.test/","x"]],Clean:[["Business One","second.test","http://second.test/","https://linkedin.com/company/second"]],Format:[["Website URL"],["https://example.test/"]]};
  const info=dataWorksheets(sheets);assert.deepEqual(info.map(x=>x.name),["Mixed","Clean"]);assert.equal(info[1].column,2);assert.equal(normalize(info.flatMap(x=>x.values)).urls.length,2);
  const workbookPath=new URL("../data/ICP.xlsx",import.meta.url);
  if(existsSync(workbookPath)){const wb=XLSX.read(readFileSync(workbookPath));const sheets=Object.fromEntries(wb.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:""})]));assert.equal(normalize(dataWorksheets(sheets).flatMap(x=>x.values)).urls.length,1310);}
});
test("review reason filters, sales prioritisation and stage export use the same results",()=>{
  const rows=[{url:"https://a.test",status:"done",r:{organizer:true,stage:"New",score:85,fields:{}}},{url:"https://b.test",status:"done",r:{organizer:true,stage:"Ready",score:20,fields:{email:"b@b.test"},upcomingEvents:[{name:"Expo"}]}},{url:"https://c.test",status:"failed",error:"Domain not found",r:{errorCategory:"dns"}}];
  const job={job:{fields:["email"]},rows};
  assert.equal(pageResults(job,resultQuery(new URLSearchParams({view:"sales"}))).rows[0].url,rows[1].url);
  assert.equal(pageResults(job,resultQuery(new URLSearchParams({view:"sales",stage:"Ready"}))).totalMatching,1);
  assert.equal(pageResults(job,resultQuery(new URLSearchParams({view:"review",failure:"dns"}))).rows[0].url,rows[2].url);
  assert.ok(exportRows(job,"organizers").head.includes("sales_stage"));
});


test("named first-party ownership and self-described event portfolios expand recall without matching unrelated hosts",async()=>{
  const branded=pageEvidence(make("https://northbridgeevents.test/",'<title>Northbridge Events</title><body>Northbridge Events regularly produces international trade shows and conferences for the industry. Our events bring buyers together.</body>'));
  const result=await evaluateEvidence([branded],{mode:"rules"});assert.equal(result.organizer,true);assert.ok(result.evidence.role.some(e=>e.kind==="named_ownership"));assert.equal(result.fields.organiser,"Northbridge Events");
  const unrelated=pageEvidence(make("https://northbridgeevents.test/",'<title>Northbridge Events</title><body>The international trade show was organised by Other Company. Northbridge Events supplied exhibition graphics and signage.</body>'));
  assert.notEqual((await evaluateEvidence([unrelated],{mode:"rules"})).organizer,true);
  const portfolio=pageEvidence(make(site,'<title>Example Organiser</title><body>Our Events Self-conceptualized exhibitions are designed for manufacturers.</body>'));
  assert.equal((await evaluateEvidence([portfolio],{mode:"rules"})).organizer,true);
});
test("event discovery directories do not acquire their listed organisers' ownership",async()=>{
  const directory='https://eventdirectory.test/';const json={"@type":"Event",name:"Business Expo",startDate:"2099-04-20",organizer:{name:"Other Business",url:directory+"organizers/other-business"}};
  const p=pageEvidence(make(directory,`<title>Event Directory — Discover Events Happening in Your City</title><meta property="og:site_name" content="Event Directory"><script type="application/ld+json">${JSON.stringify(json)}</script><body>Find events near you.</body>`));
  const result=await evaluateEvidence([p],{mode:"rules"});assert.equal(result.organizer,false);assert.equal(result.events.length,0);
});
test("ambiguous event sites get a bounded ownership discovery pass using their same-site sitemap",async()=>{
  const urls=[];const ownership=site+"about-organiser";
  const fetchPage=async url=>{urls.push(url);return url===ownership?make(url,'<title>Example Organiser</title><body>We organise exhibitions and conferences.</body>'):make(url,'<title>Industry Events</title><body>Conferences, trade shows and exhibitions. Upcoming events, speakers and sponsors.</body>');};
  let sitemapCalls=0;
  const sitemapReader=async url=>{sitemapCalls++;return {url,xml:`<urlset><url><loc>${ownership}</loc></url><url><loc>https://other.test/organiser</loc></url></urlset>`};};
  const result=await jobScan(site,{depth:2,mode:"rules",fetchPage,sitemapReader,render:false});
  assert.equal(result.organizer,true);assert.equal(result.extraPages,1);assert.equal(sitemapCalls,1);assert.deepEqual(urls,[site,ownership]);
  const quick=await jobScan(site,{depth:1,mode:"rules",fetchPage,sitemapReader,render:false});assert.equal(quick.organizer,null);assert.equal(quick.extraPages,0);
});

import {selectAiPassages} from "../lib/organiser-ai-evidence.js";
test("AI cannot promote a website merely because an unrelated conference is mentioned in a real source quote",async()=>{
  const text="We install exhibition booth systems for companies attending international conferences. Our hardware is rented by event organisers.";
  const pages=[{url:site,text,facts:{meta_title:{value:"Booth Solutions"}},events:[]}];
  const result=await decide({pages,mode:"ai",aiFn:async()=>({organizer:true,quote:"international conferences",reason:"Conference mentioned"})});
  assert.notEqual(result.organizer,true);
  const passages=selectAiPassages([{url:site,text:"Welcome to our home page"},{url:site+"about",text:"Northbridge regularly hosts relevant conferences and exhibitions."}]);
  assert.ok(passages.some(p=>p.url===site+"about"&&p.text.includes("hosts relevant conferences")));
});


test("an owned social workshop alone does not verify a B2B event organiser",async()=>{
  const page={url:site,text:"A local community workshop",facts:{},events:[{name:"Year-end wellness workshop",organizer:"Example",owned:true,categories:["Other"],timing:"upcoming",source:site}]};
  const result=await evaluateEvidence([page],{mode:"rules"});assert.equal(result.organizer,null);
});


test("an official event brand with its organiser label and participation controls can be recognised",async()=>{
 const url="https://industryinnovationfest.test/";
 const p=pageEvidence(make(url,'<title>Industry Innovation Fest 2027 | B2B Technology Event</title><body>Industry Innovation Fest 2027. Organised by: Innovation Council. Express your interest. Sponsors and speakers.</body>'));
 const result=await evaluateEvidence([p],{mode:"rules"});assert.equal(result.organizer,true);assert.ok(result.evidence.role.some(e=>e.kind==="official_named_edition"));
});
test("an explicit HTTPS certificate failure can recover using a public HTTP source",async()=>{
 const calls=[];const fetchPage=async url=>{calls.push(url);return url.startsWith('https:')?{url,ok:false,code:0,err:'TLS certificate expired'}:make(url,'<body>We organise exhibitions</body>');};
 const result=await jobScan(site,{depth:1,mode:"rules",fetchPage,render:false});assert.equal(result.organizer,true);assert.deepEqual(calls,[site,site.replace('https:','http:')]);
});


test("a participant's own structured metadata cannot turn booth attendance into organiser ownership",async()=>{
  const p={url:site,text:"Industry Summit 2027. We're heading to London for the event. Meet us at our booth.",facts:{meta_title:{value:"Industry Summit 2027"}},events:[{name:"Industry Summit 2027",organizer:"Example",owned:true,categories:["Summit"],timing:"upcoming",source:site}]};
  const r=await evaluateEvidence([p],{mode:"rules"});assert.notEqual(r.organizer,true);assert.equal(r.events.length,0);
});

test("normalization retains the supplied public event path when the same host is repeated",()=>{
 const result=normalize([site,site+"annual-congress?campaign=abc#details"]);
 assert.deepEqual(result.urls,[site+"annual-congress"]);
});

test("a missing homepage can recover from the official same-site sitemap",async()=>{
 const eventUrl=site+"annual-congress";
 const result=await jobScan(site,{depth:2,mode:"rules",render:false,fetchPage:async url=>url===eventUrl?make(url,"<title>Example Org</title><body>We organise conferences and congresses.</body>"):{url,ok:false,code:404,err:"HTTP 404"},sitemapReader:async url=>({url,xml:`<urlset><url><loc>${eventUrl}</loc></url></urlset>`})});
 assert.equal(result.organizer,true);
 assert.ok(result.pageEvidence.some(page=>page.url===eventUrl&&!page.error));
});

test("structured Microdata recognises the site's own event but excludes a different organiser",async()=>{
 const micro=(ownerUrl,ownerName)=>`<title>Example Org</title><body><div itemscope itemtype="https://schema.org/Event"><span itemprop="name">Trade Summit 2099</span><meta itemprop="startDate" content="2099-02-02"><div itemprop="organizer" itemscope itemtype="https://schema.org/Organization"><span itemprop="name">${ownerName}</span><link itemprop="url" href="${ownerUrl}"></div></div></body>`;
 const owned=await evaluateEvidence([pageEvidence(make(site,micro(site,"Example Org")))],{mode:"rules"});assert.equal(owned.organizer,true);assert.ok(owned.events.some(event=>event.name==="Trade Summit 2099"));
 const thirdParty=await evaluateEvidence([pageEvidence(make(site,micro("https://third-party.test/","Third Party")))],{mode:"rules"});assert.notEqual(thirdParty.organizer,true);assert.equal(thirdParty.events.length,0);
});

import {semanticAiOwnership} from "../lib/organiser-ai-evidence.js";
test("semantic ownership requires a genuine owner quote and event corroboration",()=>{
 const text="Our annual events bring together sector leaders. The international trade fair runs each November.";
 const page={url:site,text,facts:{company:{value:"Example Org"}}};
 const answer={organizer:true,certainty:"high",role:"owner",owner_name:"Example Org",quote:"Our annual events bring together sector leaders.",event_quote:"The international trade fair runs each November."};
 assert.equal(semanticAiOwnership(answer,[page],{evidence:[]}).length,2);
 assert.equal(semanticAiOwnership({...answer,event_quote:"A conference in another city."},[page],{evidence:[]}),null);
 assert.equal(semanticAiOwnership({...answer,certainty:"medium"},[page],{evidence:[]}),null);
 assert.equal(semanticAiOwnership({...answer,role:"provider"},[page],{evidence:[]}),null);
});

test("a submitted deep link redirected to an unrelated domain cannot verify its owner",async()=>{
 const target=site+"event";const result=await jobScan(target,{depth:2,mode:"rules",render:false,fetchPage:async url=>url===target?make("https://unrelated.test/","<body>We organise conferences.</body>"):{url,ok:false,code:404,err:"HTTP 404"},sitemapReader:async()=>null});
 assert.equal(result.organizer,null);
 assert.ok(result.evidence.external.some(page=>page.url==="https://unrelated.test/"));
});

test("legacy research crawler applies shared organiser evidence from crawled internal pages",async()=>{
 const home="https://multi-page-organiser.test/";
 const about=home+"about";
 const get=async url=>url===home?make(home,'<title>Example Events</title><meta name="description" content="Corporate event support"><body>Contact us. <a href="/about">About our company</a></body>'):url===about?make(about,'<title>About Example Events</title><body>Our company organises conferences and trade shows for business leaders.</body>'):{url,ok:false,code:404,err:"HTTP 404"};
 const result=await scanOne(home,{get,deep:true,pdf:false,yt:false,img:false,exhibitors:false,ai:false});
 assert.equal(result.org,"Yes");
 assert.equal(result.qual.verdict,"Next stage");
 assert.match(result.qual.why,/organiser|ownership/i);
});


test('semantic AI suggestions cannot automatically promote an unresolved organiser after a failed precision gate',async()=>{
 const page={url:site,text:'Our annual events bring together sector leaders. The international trade fair runs each November.',facts:{company:{value:'Example Org'}}};
 assert.equal(classifyRole([page]).organizer,null);
 const previous=process.env.SCREEN_AI_SEMANTIC;process.env.SCREEN_AI_SEMANTIC='1';
 try{
 const answer={organizer:true,certainty:'high',role:'owner',owner_name:'Example Org',quote:'Our annual events bring together sector leaders.',event_quote:'The international trade fair runs each November.'};
 const r=await decide({pages:[page],mode:'ai',aiFn:async()=>answer});
 assert.equal(r.organizer,null);assert.equal(r.ai.reviewRequired,true);assert.equal(r.ai.suggestion,true);assert.ok(r.evidence.some(e=>e.kind==='ai_review_suggestion'&&e.role==='uncertain'));
 }finally{if(previous===undefined)delete process.env.SCREEN_AI_SEMANTIC;else process.env.SCREEN_AI_SEMANTIC=previous;}
});
