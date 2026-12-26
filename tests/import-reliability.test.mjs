import test from "node:test";
import assert from "node:assert/strict";
import {parseDelimited} from "../lib/delimited-import.js";
import {dataWorksheets} from "../lib/screen-import.js";
import {normalize} from "../lib/screen-shared.js";
import {watchVisiblePage,queueIsActive,jobIsActive} from "../lib/visible-poll.js";

test("localised and tab-separated spreadsheets map the website column, without splitting quoted names",()=>{
 for(const separator of [",",";","\t"]){
  const csv='\uFEFFCompany'+separator+'Website\r\n"Agency, Inc.; Events\n""India"""'+separator+'example.org\r\nAnother'+separator+'another.org\r\n';
  const rows=parseDelimited(csv);
  assert.equal(rows[1][0],'Agency, Inc.; Events\n"India"');
  assert.deepEqual(dataWorksheets({sheet:rows})[0].values,["example.org","another.org"]);
 }
});
test("Excel separator metadata and explicit TSV work; malformed quoted records cannot silently merge rows",()=>{
 assert.deepEqual(parseDelimited('sep=;\r\nfoo;bar\n"a,b";'),[["foo","bar"],["a,b",""]]);
 assert.deepEqual(parseDelimited('name,notes\twebsite\nA, B\tx.test',{tsv:true}),[["name,notes","website"],["A, B","x.test"]]);
 assert.throws(()=>parseDelimited('name,website\n"unclosed,site.test'),/quoted cell is incomplete/);
 assert.deepEqual(parseDelimited('\uFEFF\r\n\n'),[]);
});
test("preflight diagnostics are bounded, preserve domain semantics, and hide URL credentials and query strings",()=>{
 const input=["site.test","https://www.site.test/events?ref=summer","site.test","not-a-site?key=private","https://user:secret@site.test","bad","bad2"];
 const baseline=normalize(input), preview=normalize(input,{sampleLimit:2});
 assert.deepEqual(preview.urls,baseline.urls);assert.equal(preview.bad,4);assert.equal(preview.dup,2);
 assert.deepEqual(preview.samples,{invalid:["not-a-site","(address containing @)"],duplicates:["site.test","site.test"]});
 assert.ok(!("samples" in baseline));assert.deepEqual(baseline.urls,["https://www.site.test/events"]);
});
test("only runnable work needs recurring reads; completed, paused and budget-blocked work stays quiet",()=>{
 for(const state of ["complete","paused","complete with errors","cancelled"]){
  assert.equal(queueIsActive({jobs:[{state}]}),false);assert.equal(jobIsActive({state,counts:{waiting:state==="paused"?5:0}}),false);
 }
 for(const state of ["queued","running"]){
  assert.equal(queueIsActive({jobs:[{state}]}),true);assert.equal(jobIsActive({state,counts:{waiting:3}}),true);
  assert.equal(queueIsActive({resource:{canScan:false},jobs:[{state}]}),false);assert.equal(jobIsActive({state,counts:{waiting:3},resource:{canScan:false}}),false);
 }
 assert.equal(queueIsActive({jobs:[]}),false);
});
function harness(read,apply,fail=()=>{}){
 const doc=new EventTarget();doc.hidden=false;const tasks=new Map();let seq=0,time=0;
 const stop=watchVisiblePage({read,apply,fail,interval:60,debounce:2},{doc,now:()=>time,schedule:(fn,ms)=>{tasks.set(++seq,{fn,ms});return seq;},cancel:id=>tasks.delete(id)});
 const tick=async()=>{assert.equal(tasks.size,1);const [id,{fn,ms}]=[...tasks][0];time+=ms;tasks.delete(id);await fn();};
 const visibility=hidden=>{doc.hidden=hidden;doc.dispatchEvent(new Event("visibilitychange"));};
 return {tick,stop,tasks,visibility,advance:ms=>{time+=ms;}};
}
test("poll once on an idle page; hidden tabs do not poll and active polling resumes on return",async()=>{
 let n=0,more=false;const h=harness(async()=>++n,()=>more);
 await h.tick();assert.equal(n,1);assert.equal(h.tasks.size,0);
 h.visibility(true);h.advance(65);more=true;h.visibility(false);await h.tick();assert.equal(n,2);
 assert.equal([...h.tasks.values()][0].ms,60);h.visibility(true);assert.equal(h.tasks.size,0);
 h.visibility(false);await h.tick();assert.equal(n,3);h.stop();assert.equal(h.tasks.size,0);
});
test("quota or permission rejections never retry automatically, even on tab return",async()=>{
 for(const status of [401,403,429,503]){
  let n=0;const h=harness(async()=>{throw Object.assign(Error("Stop"),{status});},()=>true,()=>n++);
  await h.tick();assert.equal(n,1);h.visibility(true);h.advance(65);h.visibility(false);assert.equal(h.tasks.size,0);h.stop();
 }
});
test("leaving a page aborts an outstanding read and suppresses its stale response",async()=>{
 let resolve,signal,applied=false;const h=harness(s=>{signal=s;return new Promise(r=>resolve=r);},()=>{applied=true;return true;});
 const pending=h.tick();h.stop();assert.equal(signal.aborted,true);resolve({});await pending;assert.equal(applied,false);assert.equal(h.tasks.size,0);
});
