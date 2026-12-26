import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPriority} from '../lib/review-priority.js';
import {getDiscoveredEvents,resultQuery,pageResults,downloadTable,summarize} from '../lib/screen-shared.js';
const e={name:'Manufacturing Summit',date:'2099-01-01',timing:'upcoming',eventCity:'Pune',eventCountry:'India',categories:['Summit'],source:'https://events.example/summit',owned:true};
const unresolved={url:'https://events.example/',status:'done',r:{organizer:null,fields:{company:'Unverified company'},discoveredEvents:[{...e,ownershipVerified:false}],reviewPriority:{score:42,band:'high',signals:[{reason:'Dated event'}]}}};
const verified={url:'https://organiser.example/',status:'done',r:{organizer:true,fields:{company:'Verified company'},events:[e],upcomingEvents:[e]}};
const failed={url:'https://fail.example/',status:'failed',r:{failed:true,errorCategory:'dns'}};
const jr={job:{id:'fixture',total:3,fields:['company']},rows:[failed,verified,unresolved]};
test('event leads are independently searchable and never become verified sales leads',()=>{
 const opts=resultQuery(new URLSearchParams('view=events&geo=Pune&event=Summit&upcoming=true'));
 assert.equal(pageResults(jr,opts).totalMatching,2);
 assert.equal(pageResults(jr,resultQuery(new URLSearchParams('view=sales'))).totalMatching,1);
 const table=downloadTable(jr,'event_leads');assert.equal(table.rows.length,2);
 const col=table.head.indexOf('Organiser ownership');assert.deepEqual(table.rows.map(row=>row[col]).sort(),['Needs ownership review','Verified']);
 assert.equal(summarize(jr.job,jr.rows).metrics.discoveredEvents,2);
});
test('human downgrade invalidates an old ownership flag; external event export retains the source',()=>{
 assert.equal(getDiscoveredEvents({organizer:false,discoveredEvents:[{...e,ownershipVerified:true}]})[0].ownershipVerified,false);
 assert.equal(getDiscoveredEvents(unresolved.r)[0].source,e.source);
});
test('review prioritises evidence-rich unresolved rows before technical failures',()=>{
 const r=pageResults(jr,resultQuery(new URLSearchParams('view=review')));assert.equal(r.rows[0].url,unresolved.url);assert.equal(r.rows[1].url,failed.url);
 const p=reviewPriority([{url:e.source,text:'We organise conferences. Register Now 2099',facts:{meta_title:{value:'Manufacturing Summit'}},events:[e]}],{organizer:null,evidence:[]});
 assert.ok(p.score>=30);assert.ok(p.signals.some(x=>x.source===e.source));assert.equal(reviewPriority([],{organizer:true}),null);
});

test("keyword-only users find dated event leads without ownership promotion; cancelled events are not upcoming",()=>{
 const event={...e,owned:false,ownershipVerified:false};
 const row={...unresolved,r:{...unresolved.r,keywordQualification:{matched:true},discoveredEvents:[event],upcomingEvents:[]}};
 const job={job:{fields:["company"]},rows:[row]};
 assert.equal(pageResults(job,resultQuery(new URLSearchParams("view=sales&geo=Pune&event=Summit&upcoming=true"))).totalMatching,1);
 row.r.discoveredEvents=[{...event,eventStatus:"EventCancelled",fieldSources:{eventCity:e.source}}];
 assert.equal(pageResults(job,resultQuery(new URLSearchParams("view=events&upcoming=true"))).totalMatching,0);
 assert.equal(pageResults(job,resultQuery(new URLSearchParams("view=sales&upcoming=true"))).totalMatching,0);
 const table=downloadTable(job,"event_leads");
 assert.equal(table.rows[0][table.head.indexOf("Timing / published status")],"Cancelled");
 assert.match(table.rows[0][table.head.indexOf("Event field sources")],/eventCity:/);
 assert.equal(table.rows[0][table.head.indexOf("Organiser ownership")],"Needs ownership review");
});
