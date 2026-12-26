import {CATALOG_FIELDS,CATALOG_EXPORT_SIZE} from './lead-catalog.js';
import {RESULT_PAGE_SIZE} from './screen-shared.js';

// No DDL, extra tables, or raw evidence transfers. All consolidation/filtering and
// pagination happen in one database snapshot. PostgreSQL 16+ validates dates safely.
const validTime=value=>`case when pg_input_is_valid(${value},'timestamp with time zone') then (${value})::timestamptz else 'epoch'::timestamptz end`;
const verdict=value=>`case when ${value}->'organizer'='true'::jsonb then 'confirmed' when ${value}->'organizer'='false'::jsonb then 'not-organiser' else 'review' end`;
const arr=value=>`case when jsonb_typeof(${value})='array' then ${value} else '[]'::jsonb end`;
const fields=CATALOG_FIELDS.map(k=>`'${k}',r#>'{fields,${k}}'`).join(',');
export const CATALOG_CTE=`with base as materialized (
 select j.id::text as job_id,j.name as job_name,j.at as job_at,t.url,t.at,r,
 regexp_replace(regexp_replace(lower(substring(t.url from '^https?://(?:[^/@]*@)?(\\[[^]]+\\]|[^:/?#]+)')),'^www\\.',''),'\\.$','') as domain,
 coalesce(r->>'engine'='human',false) as human,
 ${validTime("coalesce(nullif(r->>'reviewedAt',''),t.at::text)")} as reviewed_at,
 ${validTime("coalesce(nullif(r->>'stageUpdatedAt',''),t.at::text)")} as stage_at,
 ${verdict('r')} as decision
 from public.screen_tasks t join public.screen_jobs j on j.id=t.job_id
 cross join lateral (select jsonb_build_object('organizer',t.result->'organizer','engine',t.result->'engine','reviewedAt',t.result->'reviewedAt','stageUpdatedAt',t.result->'stageUpdatedAt','stage',t.result->'stage','reason',t.result->'reason','score',t.result->'score','fields',jsonb_build_object(${CATALOG_FIELDS.map(k=>`'${k}',t.result#>'{fields,${k}}'`).join(',')}),'fieldSources',jsonb_build_object('email',t.result#>'{fieldSources,email}','phone',t.result#>'{fieldSources,phone}'),'keywordQualification',t.result->'keywordQualification','discoveredEvents',t.result->'discoveredEvents','events',t.result->'events') as r) result
 where j.state<>'hidden' and t.status='done'
), ranked as materialized (
 select *,row_number() over(partition by domain order by job_at desc,at desc,job_id,url) as recent_rank,
 row_number() over(partition by domain order by human desc,case when human then reviewed_at end desc,case when not human then job_at end desc,case when not human then at end desc,job_id,url) as choice_rank,
 row_number() over(partition by domain order by coalesce(r->>'stage' in ('New','Researching','Ready','Contacted','Replied','Closed'),false) desc,stage_at desc,job_id,url) as stage_rank
 from base where coalesce(domain,'')<>''
), contextual as (
 select *,first_value(human) over(partition by domain order by choice_rank) as chosen_human,
 first_value(reviewed_at) over(partition by domain order by choice_rank) as chosen_reviewed_at
 from ranked
), chosen as materialized (
 select domain,
 max(job_id) filter(where choice_rank=1) as job_id,max(job_name) filter(where choice_rank=1) as job_name,
 max(job_at) filter(where choice_rank=1) as job_at,max(url) filter(where choice_rank=1) as url,
 max(decision) filter(where choice_rank=1) as decision,bool_or(human) filter(where choice_rank=1) as human,
 (jsonb_agg(r) filter(where choice_rank=1))->0 as r,
 count(*)::int as observations,count(distinct job_id)::int as sources_count,
 count(distinct decision) filter(where decision<>'review' and (not chosen_human or choice_rank=1 or job_at>chosen_reviewed_at))>1 as conflict,
 max(r->>'stage') filter(where stage_rank=1 and r->>'stage' in ('New','Researching','Ready','Contacted','Replied','Closed')) as saved_stage,
 max(job_id) filter(where stage_rank=1 and r->>'stage' in ('New','Researching','Ready','Contacted','Replied','Closed')) as saved_stage_job,
 max(url) filter(where stage_rank=1 and r->>'stage' in ('New','Researching','Ready','Contacted','Replied','Closed')) as saved_stage_url,
 jsonb_agg(jsonb_build_object('jobId',job_id,'jobName',job_name,'url',url,'jobAt',job_at,'decision',decision,'manual',human) order by recent_rank) filter(where recent_rank<=12) as history
 from contextual group by domain
), facts as materialized (
 select c.*,
 jsonb_build_object(${fields}) as fields,
 jsonb_build_object('email',r#>'{fieldSources,email}','phone',r#>'{fieldSources,phone}') as sources,
 coalesce(r#>'{keywordQualification,matched}'='true'::jsonb,false) as keyword_matched,
 coalesce((select jsonb_agg(k) from jsonb_array_elements(${arr("r#>'{keywordQualification,matches}'")}) k where coalesce(k->>'keyword','')<>'' and k->>'source'~*'^https?://'),'[]'::jsonb) as keywords,
 coalesce((coalesce(r#>>'{fields,email}','')<>'' and r#>>'{fieldSources,email}'~*'^https?://') or (coalesce(r#>>'{fields,phone}','')<>'' and r#>>'{fieldSources,phone}'~*'^https?://'),false) as contact,
 (job_at is null or $1::timestamptz-job_at>interval '90 days') as stale,
 case when c.decision='confirmed' then coalesce(c.saved_stage,'New') else '' end as stage,
 coalesce(c.saved_stage_job,c.job_id) as stage_job_id,coalesce(c.saved_stage_url,c.url) as stage_url,
 coalesce(events.upcoming,'[]'::jsonb) as upcoming
 from chosen c
 left join lateral (
  select jsonb_agg(e || jsonb_build_object('ownershipVerified',coalesce(c.decision='confirmed' and (e->'ownershipVerified'='true'::jsonb or (not(e?'ownershipVerified') and e->'owned'='true'::jsonb)),false))) as upcoming from (
   select e from jsonb_array_elements(case when jsonb_typeof(c.r->'discoveredEvents')='array' then c.r->'discoveredEvents' else ${arr("c.r->'events'")} end) with ordinality ev(e,ord)
   cross join lateral (select case
    when e->>'date'~'^\\d{4}-\\d{2}-\\d{2}(T.*)?$' then left(e->>'date',10)
    when e->>'date'~*'^(\\d{1,2}\\s+[a-z]+\\s+20\\d{2}|[a-z]+\\s+\\d{1,2},?\\s+20\\d{2})$' then e->>'date'
   end as date_text) dt
   where coalesce(e->>'name','')<>'' and e->>'source'~*'^https?://'
    and coalesce(e->>'eventStatus','') !~* 'Event(Cancelled|Postponed)'
    and case when pg_input_is_valid(date_text,'date') then date_text::date>=($1::timestamptz at time zone 'UTC')::date else false end
   order by ord limit 5
  ) upcoming_events
 ) events on true
), leads as materialized (
 select *,decision='confirmed' and not conflict and not stale and contact and stage in ('New','Researching','Ready') as ready
 from facts
), filtered as materialized (
 select * from leads where
 ($2='all' or ($2='ready' and ready) or ($2='confirmed' and decision='confirmed') or ($2='keyword' and keyword_matched and decision<>'confirmed') or ($2='conflict' and conflict) or ($2='review' and decision='review') or ($2='not-organiser' and decision='not-organiser'))
 and (not $3::boolean or jsonb_array_length(upcoming)>0) and (not $4::boolean or contact)
 and ($5='' or strpos(lower(concat_ws(' ',fields->>'country',fields->>'state',fields->>'city',fields->>'event_city',fields->>'event_region',fields->>'event_country',(select string_agg(concat_ws(' ',e->>'eventCity',e->>'eventRegion',e->>'eventCountry',e->>'venue'),' ') from jsonb_array_elements(upcoming) e))),$5)>0)
 and ($6='' or strpos(lower(concat_ws(' ',domain,fields->>'company',fields->>'organiser',fields->>'email',fields->>'event_category', (select string_agg(k->>'keyword',' ') from jsonb_array_elements(keywords) k where keyword_matched),(select string_agg(e->>'name',' ') from jsonb_array_elements(upcoming) e))),$6)>0)
), bounds as (select count(*)::int as total,least($7::int,greatest(0,(count(*)::int-1)/$8::int)) as page from filtered)
`;
const leadObject=`jsonb_build_object('domain',domain,'url',url,'jobId',job_id,'jobName',job_name,'jobAt',job_at,'decision',decision,'manual',human,'conflict',conflict,'keywordMatched',keyword_matched,'keywords',case when keyword_matched then keywords else '[]'::jsonb end,'fields',fields,'sources',sources,'contact',contact,'stale',stale,'ready',ready,'stage',stage,'stageJobId',stage_job_id,'stageUrl',stage_url,'upcoming',upcoming,'reason',coalesce(r->>'reason',''),'score',r->'score','observations',observations,'sourcesCount',sources_count,'history',history,
'nextAction',case when conflict then 'Resolve contradictory ownership evidence' when decision<>'confirmed' then 'Review organiser ownership' when stage='Contacted' then 'Review previous outreach before following up' when stage='Replied' then 'Review the response and next step' when stage='Closed' then 'Closed; do not start duplicate outreach' when stale then 'Refresh website evidence' when not contact then 'Find a source-backed business contact' else 'Research fit and prepare outreach' end)`;
export function catalogStatement(q,{exporting=false,now=new Date()}={}){
 const size=exporting?CATALOG_EXPORT_SIZE:RESULT_PAGE_SIZE;
 return {text:CATALOG_CTE+`, selected as materialized (select ${leadObject} as item from filtered order by ready desc,conflict desc,(decision='confirmed') desc,keyword_matched desc,jsonb_array_length(upcoming) desc,domain collate "C" limit $8 offset (select page*$8 from bounds)), payload as (select coalesce(sum(octet_length(item::text)),0)>$9::int as oversized from selected) select bounds.*,payload.oversized,
 (select jsonb_build_object('unique',count(*),'observations',coalesce(sum(observations),0),'confirmed',count(*) filter(where decision='confirmed'),'keyword',count(*) filter(where keyword_matched and decision<>'confirmed'),'ready',count(*) filter(where ready),'conflicts',count(*) filter(where conflict)) from leads) as summary,
 case when payload.oversized then '[]'::jsonb else coalesce((select jsonb_agg(item) from selected),'[]'::jsonb) end as rows from bounds cross join payload`,
 values:[new Date(now).toISOString(),q.category,q.upcoming,q.contact,q.geo,q.search,q.page,size,exporting?3500000:140000]};
}

export async function postgresCatalog(pool,q,options={}){
 const client=await pool.connect();
 try{
  await client.query('begin read only');
  // Fail closed rather than monopolising free-tier CPU when the corpus outgrows it.
  await client.query("set local statement_timeout='8s'");
  const statement=catalogStatement(q,options),result=(await client.query(statement)).rows[0];
  await client.query('commit');
  return {...result,pageSize:options.exporting?CATALOG_EXPORT_SIZE:RESULT_PAGE_SIZE,exportPageSize:CATALOG_EXPORT_SIZE};
 }catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{client.release();}
}
