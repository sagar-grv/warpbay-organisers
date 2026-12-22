Warning: truncated output (original token count: 2003)
Total output lines: 100

// SQLite local queue: one transaction creates a job and all tasks; lease tokens fence late results.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname,resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { summarize } from "./screen-shared.js";
export const LEASE_MS=180000, MAX_TRIES=3;
const decode=r=>({...r,fields:JSON.parse(r.fields),total:r.total,at:r.at});
const task=r=>({url:r.url,status:r.status,attempts:r.attempts,error:r.error,at:r.at,...(r.result?{r:JSON.parse(r.result)}:{})});
export function openQueue(path=process.env.QUEUE_FILE || ".local/screening.sqlite") {
  if(path!==":memory:")mkdirSync(dirname(resolve(path)),{recursive:true});
  const db=new DatabaseSync(path);
  db.exec(`pragma journal_mode=WAL; pragma busy_timeout=5000; pragma foreign_keys=ON;
    create table if not exists screen_jobs(id text primary key,name text not null,depth integer not null,conditions text not null,fields text not null,mode text not null,total integer not null,state text not null,at text not null);
    create table if not exists screen_tasks(job_id text not null references screen_jobs(id),url text not null,status text not null,attempts integer not null default 0,result text,error text,at text not null,ready_at integer not null default 0,lease_until integer,lease_token text,primary key(job_id,url));
    create index if not exists screen_tasks_ready on screen_tasks(status,ready_at,lease_until);
    create table if not exists screen_pages(job_id text not null,url text not null,source text not null,external integer not null,hash text not null,evidence text not null,primary key(job_id,url,source,external));
    create table if not exists screen_history(id integer primary key,job_id text,url text,result text,at text not null);
    create table if not exists screen_worker_lease(name text primary key,owner text not null,lease_until integer not null);`);
  const transaction=fn=>{db.exec("begin immediate");try{const result=fn();db.exec("commit");return result;}catch(e){db.exec("rollback");throw e;}};
  const at=()=>new Date().toISOString();
  return {
    close:()=>db.close(),
    acquireWorkerLease(owner,ttl=180) {
      return transaction(()=>{
        const now=Date.now();
        const current=db.prepare("select owner,lease_until from screen_worker_lease where name='screening'").get();
        if(current&&current.owner!==owner&&current.lease_until>now)return false;
        db.prepare("insert into screen_worker_lease(name,owner,lease_until) values('screening',?,?) on conflict(name) do update set owner=excluded.owner,lease_until=excluded.lease_until").run(owner,now+ttl*1000);
        return true;
      });
    },
    releaseWorkerLease(owner) {return db.prepare("delete from screen_worker_lease where name='screening' and owner=?").run(owner).changes>0;},
    create({name,depth,conditions,fields,mode,urls}) {
      const id=randomUUID(),stamp=at();
      transaction(()=>{
        db.prepare("insert into screen_jobs values(?,?,?,?,?,?,?,?,?)").run(id,name,depth,conditions,JSON.stringify(fields),mode,urls.length,"active",stamp);
        const add=db.prepare("insert into screen_tasks(job_id,url,status,at) values(?,?,'queued',?)");
        for(const url of urls)add.run(id,url,stamp);
      });return id;
    },
    list() {
      return db.prepare("select * from screen_jobs where state!='hidden' order by at desc").all().map(r=>{
        const job=decode(r);
        const rows=db.prepare("select url,status,attempts,result,error,at from screen_tasks where job_id=?").all(job.id).map(task);
        return {...job,...summarize(job,rows)};
      });
    },
    read(id) {
      const r=db.prepare("select * from screen_jobs where id=?").get(id);if(!r)return null;
      const job=decode(r),rows=db.prepare("select * from screen_tasks where job_id=? order by rowid").all(id).map(task);
      return {job,rows,...summarize(job,rows)};
    },
    state(id,action) {
      return transaction(()…3 tokens truncated…  const j=db.prepare("select * from screen_jobs where id=?").get(id);
        if(!j)return false;
        const next={pause:"paused",resume:"active",cancel:"cancelled",hide:"hidden"}[action];
        if(!next||["cancelled","hidden"].includes(j.state)&&action!=="hide")return false;
        if(action==="cancel"||action==="hide")db.prepare("update screen_tasks set status='cancelled',lease_token=null,at=? where job_id=? and status in ('queued','retry','running')").run(at(),id);
        db.prepare("update screen_jobs set state=? where id=?").run(next,id);return true;
      });
    },
    claim(limit=5,jobId=null,now=Date.now()) {
      return transaction(()=>{
        // Exhausted leases are terminal; every claim counts as one attempt, including worker crashes.
        db.prepare("update screen_tasks set status='failed',error='Worker lease expired',lease_token=null,at=? where status='running' and lease_until<=? and attempts>=?").run(at(),now,MAX_TRIES);
        const selected=db.prepare(`select t.*,j.depth,j.conditions,j.fields,j.mode from screen_tasks t join screen_jobs j on j.id=t.job_id
          where j.state='active' and (? is null or j.id=?) and t.attempts<? and ((t.status in ('queued','retry') and t.ready_at<=?) or (t.status='running' and t.lease_until<=?)) order by t.rowid limit ?`).all(jobId,jobId,MAX_TRIES,now,now,limit);
        return selected.map(r=>{const token=randomUUID();db.prepare("update screen_tasks set status='running',attempts=attempts+1,lease_token=?,lease_until=?,at=? where job_id=? and url=?").run(token,now+LEASE_MS,at(),r.job_id,r.url);return {...r,fields:JSON.parse(r.fields),attempts:r.attempts+1,lease_token:token};});
      });
    },
    finish(t,result,now=Date.now()) {
      return transaction(()=>{
        const current=db.prepare("select * from screen_tasks where job_id=? and url=? and lease_token=? and status='running' and lease_until>?").get(t.job_id,t.url,t.lease_token,now);
        if(!current)return false;
        const {pageEvidence=[],...res}=result;const success=!result.failed;
        const status=success?"done":current.attempts>=MAX_TRIES?"failed":"retry";
        const raw=JSON.stringify(res);
        const add=db.prepare("insert or replace into screen_pages values(?,?,?,?,?,?)");
        for(const page of pageEvidence)add.run(t.job_id,t.url,page.url,page.external?1:0,page.hash||"",JSON.stringify(page));
        if(success)db.prepare("insert into screen_history(job_id,url,result,at) values(?,?,?,?)").run(t.job_id,t.url,raw,at());
        db.prepare("update screen_tasks set status=?,result=?,error=?,ready_at=?,lease_until=null,lease_token=null,at=? where job_id=? and url=?").run(status,status==="retry"?null:raw,result.error||null,now+(success?0:1000*2**current.attempts),at(),t.job_id,t.url);
        return true;
      });
    },
    saveEvaluation(id,url,expectedAt,result) {
      return transaction(()=>{const raw=JSON.stringify(result);const stamp=at();const updated=db.prepare("update screen_tasks set result=?,at=? where job_id=? and url=? and status='done' and at=?").run(raw,stamp,id,url,expectedAt);if(!updated.changes)return false;db.prepare("insert into screen_history(job_id,url,result,at) values(?,?,?,?)").run(id,url,raw,stamp);return true;});
    },
    evidence(id,url){return db.prepare("select evidence from screen_pages where job_id=? and url=? order by rowid").all(id,url).map(r=>JSON.parse(r.evidence));},
    review(id,url,organizer,reason) {
      return transaction(()=>{
        const row=db.prepare("select result from screen_tasks where job_id=? and url=? and status='done'").get(id,url);if(!row)return false;
        const result={...JSON.parse(row.result),organizer,reason,engine:"human",confidence:null};
        const raw=JSON.stringify(result);db.prepare("insert into screen_history(job_id,url,result,at) values(?,?,?,?)").run(id,url,raw,at());db.prepare("update screen_tasks set result=?,at=? where job_id=? and url=?").run(raw,at(),id,url);return true;
      });
    }
  };
}

