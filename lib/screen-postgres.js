import pg from "pg";
import {postgresCatalog} from "./catalog-postgres.js";
import {SUPABASE_CA} from "./supabase-ca.js";
import {randomUUID} from "node:crypto";
import {summarize,summarizeStats,RESULT_PAGE_SIZE} from "./screen-shared.js";
import {CATALOG_FIELDS,CATALOG_LIMIT,catalogObservation} from "./lead-catalog.js";

const validId=id=>/^[\da-f-]{36}$/i.test(id||"");
const numeric=json=>`case when jsonb_typeof(${json})='number' then (${json}#>>'{}')::double precision else 0 end`;
const duration=numeric("t.result->'durationMs'");
const calls=numeric("t.result#>'{ai,calls}'");
const input=numeric("t.result#>'{ai,inputTokens}'");
const output=numeric("t.result#>'{ai,outputTokens}'");
const status=`case when t.status='done' and t.result->'organizer'='true'::jsonb then 'TRUE'
                   when t.status='done' and t.result->'organizer'='false'::jsonb then 'FALSE'
                   when t.status='done' then 'NULL' else upper(t.status) end`;
const keywordMatchedSql=`(t.status='done' and t.result#>'{keywordQualification,matched}'='true'::jsonb)`;
const keywordOnlySql=`(${keywordMatchedSql} and (${status})<>'TRUE')`;
const qualifiedLeadSql=`((${status})='TRUE' or ${keywordMatchedSql})`;
const eventArray=`case when jsonb_typeof(t.result->'discoveredEvents')='array' then t.result->'discoveredEvents' when jsonb_typeof(t.result->'events')='array' then t.result->'events' else '[]'::jsonb end`;
const validEvent="coalesce(ev->>'name','')<>'' and coalesce(ev->>'date','')<>'' and coalesce(ev->>'source','')<>''";
const eventCount=`(select count(*)::int from jsonb_array_elements(${eventArray}) ev where ${validEvent})`;
const upcomingDiscovery=`exists(select 1 from jsonb_array_elements(${eventArray}) ev where ${validEvent} and ev->>'timing'='upcoming' and coalesce(ev->>'eventStatus','') !~* 'Event(Cancelled|Postponed)')`;
const eventText=(keys)=>`coalesce((select string_agg(concat_ws(' ',${keys.map(k=>`ev->>'${k}'`).join(',')}),' ') from jsonb_array_elements(${eventArray}) ev where ${validEvent}),'')`;
const summaryQuery=`select to_jsonb(j) as job,s.* from public.screen_jobs j
cross join lateral (
  select count(*) filter(where ${status}='TRUE')::int as organizer,
         count(*) filter(where ${status}='FALSE')::int as "notOrganizer",
         count(*) filter(where ${status}='NULL')::int as unverified,
         count(*) filter(where t.status='failed')::int as failed,
         count(*) filter(where t.status='cancelled')::int as cancelled,
         count(*) filter(where t.status not in ('done','failed','cancelled'))::int as waiting,
         count(*) filter(where t.status='running' and t.lease_until>now())::int as "activeTasks",
         coalesce(sum(${duration}),0) as duration,
         coalesce(sum(${calls}),0) as "aiCalls",
         coalesce(sum(${input}),0) as "inputTokens",
         coalesce(sum(${output}),0) as "outputTokens",
         count(*) filter(where (${calls})>0)::int as "aiEvaluated",
         coalesce(sum(case when jsonb_typeof(t.result->'upcomingEvents')='array' then jsonb_array_length(t.result->'upcomingEvents') else 0 end),0)::int as upcoming,
         coalesce(sum(case when t.status='done' then ${eventCount} else 0 end),0)::int as "discoveredEvents",
         count(*) filter(where t.status='done' and ${eventCount}>0)::int as "discoveredSites",
         count(*) filter(where ${keywordMatchedSql})::int as "keywordQualified",
         count(*) filter(where ${keywordOnlySql})::int as "keywordOnly"
  from public.screen_tasks t where t.job_id=j.id
) s`;
const row=t=>({url:t.url,status:t.status,attempts:t.attempts,error:t.error,at:t.at,...(t.result?{r:t.result}:{})});
const summarizeRow=({job,organizer,notOrganizer,unverified,failed,cancelled,waiting,...metrics})=>({job,...summarizeStats(job,{organizer,notOrganizer,unverified,failed,cancelled,waiting},metrics)});

function resultFilter(id,{view,filters}){
  const values=[id],parts=["t.job_id=$1"];
  const bind=value=>{values.push(value);return "$"+values.length;};
  const contains=(field,value)=>parts.push(`strpos(lower(${field}),lower(${bind(value)}))>0`);
  const field=k=>`coalesce(t.result#>>'{fields,${k}}','')`;
  if(view==="review")parts.push(`(${status}) in ('NULL','FAILED')`);
  if(view==="sales")parts.push(qualifiedLeadSql);
  if(view==="events")parts.push(`t.status='done' and ${eventCount}>0`);
  if(filters.category==="KEYWORD")parts.push(keywordOnlySql);
  else if(filters.category!=="All")parts.push(`(${status})=${bind(filters.category)}`);
  const discoverText=keys=>view==="events"?eventText(keys):view==="sales"?`case when ${keywordOnlySql} then ${eventText(keys)} else '' end`:"NULL";
  const projectedUpcoming=`exists(select 1 from jsonb_array_elements(case when jsonb_typeof(t.result->'upcomingEvents')='array' then t.result->'upcomingEvents' else '[]'::jsonb end) e where coalesce(e->>'timing','upcoming')='upcoming' and coalesce(e->>'eventStatus','') !~* 'Event(Cancelled|Postponed)')`;
  if(filters.geo)contains(`concat_ws(' ',${field("country")},${field("state")},${field("city")},${field("event_city")},${field("event_region")},${field("event_country")},${field("event_venue")},${discoverText(["venue","eventCity","eventRegion","eventCountry"])})`,filters.geo);
  if(filters.event)contains(`concat_ws(' ',${field("event_category")},${discoverText(["name","categories"])})`,filters.event);
  if(filters.minScore)parts.push(`(${numeric("t.result->'score'")})>=${bind(Number(filters.minScore))}`);
  if(filters.minConfidence)parts.push(`(${numeric("t.result->'confidence'")})>=${bind(Number(filters.minConfidence))}`);
  if(filters.stage)parts.push(`(${status})='TRUE' and coalesce(t.result->>'stage','New')=${bind(filters.stage)}`);
  if(filters.failure)parts.push(`t.status='failed' and t.result->>'errorCategory'=${bind(filters.failure)}`);
  if(filters.contacts)parts.push(`(${field("email")}<>'' or ${field("phone")}<>'')`);
  if(filters.upcoming)parts.push(view==="events"?upcomingDiscovery:view==="sales"?`case when ${keywordOnlySql} then ${upcomingDiscovery} else ${projectedUpcoming} end`:projectedUpcoming);
  if(filters.search)contains(`concat_ws(' ',t.url,${field("company")},${field("organiser")},${field("email")},t.result->>'reason',${discoverText(["name","categories"])})`,filters.search);
  return {where:parts.join(" and "),values};
}

// Preview connections use only the dedicated screening login. The database
// aggregates job summaries and returns one result page at a time.
export function openPostgresQueue(connectionString) {
  const pool=new pg.Pool({connectionString,max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:15000,statement_timeout:12000,query_timeout:15000,ssl:{ca:SUPABASE_CA,rejectUnauthorized:true}});
  pool.on("error",error=>console.warn("Screening pool idle connection closed:",error.code||error.name));
  const query=async(sql,values=[])=>(await pool.query(sql,values)).rows;
  const rpc=async(sql,values)=>(await query(sql,values))[0]?.value;
  const selectRows="select t.url,t.status,t.attempts,t.error,t.at::text as at,t.result from public.screen_tasks t";
  const jobFor=async id=>validId(id)?(await query("select * from public.screen_jobs where id=$1",[id]))[0]||null:null;
  return {
    resourceStatus:()=>rpc("select public.screen_resource_status() as value",[]),
    updateResourcePolicy:(patch,actor)=>rpc("select public.screen_update_resource_policy($1::jsonb,$2) as value",[JSON.stringify(patch),actor]),
    reserveApi:bytes=>rpc("select public.screen_reserve_api($1::bigint) as value",[bytes]),
    create:j=>rpc("select public.screen_create($1,$2,$3,$4,$5::jsonb,$6,$7::text[]) as value",[randomUUID(),j.name,j.depth,j.conditions,JSON.stringify(j.fields),j.mode,j.urls]),
    acquireWorkerLease:(owner,ttl=180)=>rpc("select public.screen_worker_acquire($1,$2,$3) as value",["screening",owner,ttl]),
    releaseWorkerLease:owner=>rpc("select public.screen_worker_release($1,$2) as value",["screening",owner]),
    async recentResolvedDomains(domains,depth){
      const domain="regexp_replace(regexp_replace(lower(substring(t.url from '^https?://(?:[^/@]*@)?(\\[[^]]+\\]|[^:/?#]+)')),'^www\\.',''),'\\.$','')";
      const rows=await query("with recent as (select "+domain+" as domain,j.at as job_at,j.depth,t.result->'organizer' as verdict,t.result->'evidenceLimited' as limited,t.at from public.screen_tasks t join public.screen_jobs j on j.id=t.job_id where j.state<>'hidden' and t.status='done' and j.at>=now()-interval '7 days' and "+domain+"=any($1::text[])), latest as (select distinct on(domain) domain,depth,verdict,limited from recent order by domain,job_at desc,at desc), conflicts as(select domain from recent where verdict in ('true'::jsonb,'false'::jsonb) group by domain having count(distinct verdict)>1) select l.domain from latest l left join conflicts c using(domain) where c.domain is null and l.depth>=$2 and l.verdict in ('true'::jsonb,'false'::jsonb) and l.limited is distinct from 'true'::jsonb",[domains,depth]);
      return rows.map(r=>r.domain);
    },
    async listPage(page=0){
      const size=50;const [count]=await query("select count(*)::int as n from public.screen_jobs where state<>'hidden'");
      const current=Math.min(Math.max(0,page),Math.max(0,Math.ceil(count.n/size)-1));
      const rows=await query("with recent as (select * from public.screen_jobs where state<>'hidden' order by at desc,id limit $1 offset $2) "+summaryQuery.replace("public.screen_jobs j","recent j")+" order by j.at desc,j.id",[size,current*size]);
      return {jobs:rows.map(result=>{const {job,...summary}=summarizeRow(result);return {...job,...summary};}),page:current,total:count.n,pageSize:size};
    },
    async exportChunk(id,kind,part=0){
      const job=await jobFor(id);if(!job)return null;
      const kindWhere={organizers:status+"='TRUE'",unverified:status+"='NULL'",failed:"t.status='failed'",event_leads:"t.status='done' and "+eventCount+">0",qualified_leads:qualifiedLeadSql,keyword_leads:keywordOnlySql,all:"true"}[kind];
      if(!kindWhere)return null;
      const rows=(await query(selectRows+" where t.job_id=$1 and ("+kindWhere+") order by t.url limit 500 offset $2",[id,part*500])).map(row);
      return {job,rows};
    },
    async list(){
      const rows=await query(summaryQuery+" where j.state<>'hidden' order by j.at desc,j.id");
      return rows.map(result=>{const {job,...summary}=summarizeRow(result);return {...job,...summary};});
    },
    catalogPage:q=>postgresCatalog(pool,q),
    catalogExport:q=>postgresCatalog(pool,q,{exporting:true}),
    async catalogObservations(){
      // Project only the small lead facts, never transfer raw page evidence.
      const fields=CATALOG_FIELDS.map(k=>"'"+k+"',t.result#>'{fields,"+k+"}'").join(",");
      const data=await query("select j.id as job_id,j.name as job_name,j.at::text as job_at,t.url,t.status,t.at::text as at,jsonb_build_object('organizer',t.result->'organizer','engine',t.result->'engine','reviewedAt',t.result->'reviewedAt','reason',t.result->'reason','stage',t.result->'stage','stageUpdatedAt',t.result->'stageUpdatedAt','score',t.result->'score','confidence',t.result->'confidence','fields',jsonb_build_object("+fields+"),'fieldSources',jsonb_build_object('email',t.result#>'{fieldSources,email}','phone',t.result#>'{fieldSources,phone}'),'keywordQualification',t.result->'keywordQualification','discoveredEvents',t.result->'discoveredEvents','events',t.result->'events','upcomingEvents',t.result->'upcomingEvents') as result from public.screen_tasks t join public.screen_jobs j on j.id=t.job_id where j.state<>'hidden' and t.status='done' limit $1",[CATALOG_LIMIT+1]);
      return data.map(t=>catalogObservation({id:t.job_id,name:t.job_name,at:t.job_at},row(t)));
    },
    async read(id){
      const job=await jobFor(id);if(!job)return null;
      const rows=(await query(selectRows+" where t.job_id=$1 order by t.url",[id])).map(row);
      return {job,rows,...summarize(job,rows)};
    },
    async readPage(id,options){
      if(!validId(id))return null;
      const {where,values}=resultFilter(id,options);
      const order=options.view==="sales"?`((${status})='TRUE') desc, case when jsonb_typeof(t.result->'upcomingEvents')='array' then jsonb_array_length(t.result->'upcomingEvents')>0 else false end desc, (coalesce(t.result#>>'{fields,email}','')<>'' or coalesce(t.result#>>'{fields,phone}','')<>'') desc, ${numeric("t.result->'score'")} desc, t.url`:options.view==="review"?`(t.status='failed') asc, ${numeric("t.result#>'{reviewPriority,score}'")} desc,t.url`:options.view==="events"?`${upcomingDiscovery} desc,t.url`:"t.url";
      // One snapshot and one round trip for progress, filtered count and current page.
      const size=RESULT_PAGE_SIZE;
      const [data]=await query(`with summary as (${summaryQuery} where j.id=$1),
        matching as (select count(*)::int as n from public.screen_tasks t where ${where}),
        bounds as (select n,least($${values.length+1}::int,greatest(0,(n-1)/${size})) as page from matching)
        select summary.*,bounds.n,bounds.page,
          array(select row_to_json(item) from (
            ${selectRows} where ${where} order by ${order}
            limit ${size} offset (select page*${size} from bounds)
          ) item) as items
        from summary cross join bounds`,[...values,options.page]);
      if(!data)return null;
      const {items,n,page,...stats}=data;
      return {...summarizeRow(stats),rows:items.map(row),totalMatching:n,page};
    },
    async retryUrls(id,kind,failure=""){
      if(!await jobFor(id))return null;
      const rows=await query(`select t.url from public.screen_tasks t where t.job_id=$1 and (${status})=$2 ${failure?"and t.result->>'errorCategory'=$3":""} order by t.url limit 1001`,failure?[id,kind,failure]:[id,kind]);
      return rows.map(r=>r.url);
    },
    async hasJob(id){return Boolean(await jobFor(id));},
    async readTask(id,url){
      const job=await jobFor(id);if(!job)return null;
      const [task]=await query(selectRows+" where t.job_id=$1 and t.url=$2",[id,url]);
      return {job,rows:task?[row(task)]:[]};
    },
    state:(id,action)=>rpc("select public.screen_state($1,$2) as value",[id,action]),
    claim:(limit,jobId=null)=>query("select * from public.screen_claim($1,$2)",[limit,jobId]),
    finish(task,result){
      const {pageEvidence=[],...data}=result;
      return rpc("select public.screen_finish($1,$2,$3,$4::jsonb,$5::jsonb,$6) as value",[task.job_id,task.url,task.lease_token,JSON.stringify(data),JSON.stringify(pageEvidence),result.failed?(result.error||"Processing failed"):null]);
    },
    async evidence(id,url){return (await query("select evidence from public.screen_pages where job_id=$1 and url=$2 order by source",[id,url])).map(p=>p.evidence);},
    saveEvaluation:(id,url,expectedAt,result)=>rpc("select public.screen_save_evaluation($1,$2,$3,$4::jsonb) as value",[id,url,expectedAt,JSON.stringify(result)]),
    review:(id,url,organizer,reason)=>rpc("select public.screen_review($1,$2,$3::jsonb,$4) as value",[id,url,JSON.stringify(organizer),reason]),
    close:()=>pool.end()
  };
}
