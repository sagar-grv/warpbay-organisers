import {test} from "node:test";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {RULESET_VERSION} from "../lib/ownership-scope.js";
import {recentResolvedStatement} from "../lib/screen-reuse.js";

test("recent reuse binds current rule version, scope completeness and manual decision exemption",()=>{
 const domains=["a.test"];const q=recentResolvedStatement(domains,2);
 assert.deepEqual(q.values,[domains,2,RULESET_VERSION]);
 assert.match(q.text,/l\.engine='human' or \(l\.ruleset=\$3 and l\.scoped='true'::jsonb\)/);
 assert.match(q.text,/c\.domain is null/);assert.match(q.text,/l\.limited is distinct from 'true'::jsonb/);
 assert.ok(!q.text.includes("a.test"));assert.ok(!/\bupdate\b|\bdelete\b|\binsert\b/i.test(q.text));
});
test("isolated SQL reuse allows latest scoped and human decisions; rejects old, partial, shallow, unresolved and conflicting results",{skip:!process.env.CATALOG_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(pathToFileURL(process.env.CATALOG_PGLITE_MODULE).href),db=new PGlite();
 try{
 await db.exec("create table screen_jobs(id text primary key,state text,at timestamptz,depth integer); create table screen_tasks(job_id text,url text,status text,at timestamptz,result jsonb);");
 const current={organizer:true,engine:"rules",ruleset:RULESET_VERSION,ownershipScopeComplete:true};
 const rows=[
 ["new",current,2],["old",{...current,ruleset:"role-evidence-v8-review-gate"},2],["partial",{...current,ownershipScopeComplete:false},2],["human",{organizer:true,engine:"human"},2],["negative",{...current,organizer:false},2],["limited",{...current,evidenceLimited:true},2],["shallow",current,1],["review",{...current,organizer:null},2],["conflict",current,2]
 ];
 for(const [domain,result,depth] of rows){await db.query("insert into screen_jobs values($1,'active',now(),$2)",[domain,depth]);await db.query("insert into screen_tasks values($1,$2,'done',now(),$3::jsonb)",[domain,"https://"+domain+".test/",JSON.stringify(result)]);}
 await db.exec("insert into screen_jobs values('previous','active',now()-interval '1 day',2)");
 await db.query("insert into screen_tasks values('previous','https://conflict.test/','done',now()-interval '1 day',$1::jsonb)",[JSON.stringify({...current,organizer:false})]);
 const q=recentResolvedStatement(rows.map(([name])=>name+".test"),2),result=await db.query(q.text,q.values);
 assert.deepEqual(result.rows.map(r=>r.domain).sort(),["human.test","negative.test","new.test"]);
 }finally{await db.close();}
});
