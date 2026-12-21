import pg from "pg";
import { SUPABASE_CA } from "./supabase-ca.js";
import { randomUUID } from "node:crypto";
import { summarize } from "./screen-shared.js";

// The preview uses a separate PostgreSQL login with access confined to
// screen_* tables and RPCs. No legacy application API key is needed.
export function openPostgresQueue(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    ssl: { ca: SUPABASE_CA, rejectUnauthorized: true }
  });
  const query = async (sql, values = []) => (await pool.query(sql, values)).rows;
  const row = t => ({
    url: t.url,
    status: t.status,
    attempts: t.attempts,
    error: t.error,
    at: t.at,
    ...(t.result ? {r:t.result} : {})
  });
  const rpc = async (sql, values) => (await query(sql, values))[0]?.value;
  async function readRows(jobId) {
    return (await query("select url,status,attempts,error,at::text as at,result from public.screen_tasks where job_id=$1 order by url", [jobId])).map(row);
  }
  return {
    create: j => rpc("select public.screen_create($1,$2,$3,$4,$5::jsonb,$6,$7::text[]) as value", [randomUUID(),j.name,j.depth,j.conditions,JSON.stringify(j.fields),j.mode,j.urls]),
    async list() {
      const jobs = await query("select * from public.screen_jobs where state<>'hidden' order by at desc,id");
      return Promise.all(jobs.map(async job=>({...job,...summarize(job,await readRows(job.id))})));
    },
    async read(id) {
      if (!/^[\da-f-]{36}$/i.test(id)) return null;
      const [job] = await query("select * from public.screen_jobs where id=$1",[id]);
      if (!job) return null;
      const rows = await readRows(id);
      return {job,rows,...summarize(job,rows)};
    },
    state:(id,action)=>rpc("select public.screen_state($1,$2) as value",[id,action]),
    claim:(limit,jobId=null)=>query("select * from public.screen_claim($1,$2)",[limit,jobId]),
    finish(task,result) {
      const {pageEvidence=[],...data}=result;
      return rpc("select public.screen_finish($1,$2,$3,$4::jsonb,$5::jsonb,$6) as value",
        [task.job_id,task.url,task.lease_token,JSON.stringify(data),JSON.stringify(pageEvidence),result.failed?(result.error||"Processing failed"):null]);
    },
    async evidence(id,url) {
      return (await query("select evidence from public.screen_pages where job_id=$1 and url=$2 order by source",[id,url])).map(p=>p.evidence);
    },
    saveEvaluation:(id,url,expectedAt,result)=>rpc("select public.screen_save_evaluation($1,$2,$3,$4::jsonb) as value",[id,url,expectedAt,JSON.stringify(result)]),
    review:(id,url,organizer,reason)=>rpc("select public.screen_review($1,$2,$3::jsonb,$4) as value",[id,url,JSON.stringify(organizer),reason]),
    close:()=>pool.end()
  };
}
