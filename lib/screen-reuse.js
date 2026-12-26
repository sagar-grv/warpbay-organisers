import {RULESET_VERSION} from "./ownership-scope.js";

// Reusing an earlier automated decision would bypass a newly corrected
// classifier. Keep manual reviews eligible according to the same recency,
// depth, conflict and complete-evidence conditions; never change any record.
export function recentResolvedStatement(domains,depth){
  const domain="regexp_replace(regexp_replace(lower(substring(t.url from '^https?://(?:[^/@]*@)?(\\[[^]]+\\]|[^:/?#]+)')),'^www\\.',''),'\\.$','')";
  return {
    text:"with recent as (select "+domain+" as domain,j.at as job_at,j.depth,t.result->'organizer' as verdict,t.result->'evidenceLimited' as limited,t.result->>'engine' as engine,t.result->>'ruleset' as ruleset,t.result->'ownershipScopeComplete' as scoped,t.at from public.screen_tasks t join public.screen_jobs j on j.id=t.job_id where j.state<>'hidden' and t.status='done' and j.at>=now()-interval '7 days' and "+domain+"=any($1::text[])), latest as (select distinct on(domain) domain,depth,verdict,limited,engine,ruleset,scoped from recent order by domain,job_at desc,at desc), conflicts as(select domain from recent where verdict in ('true'::jsonb,'false'::jsonb) group by domain having count(distinct verdict)>1) select l.domain from latest l left join conflicts c using(domain) where c.domain is null and l.depth>=$2 and l.verdict in ('true'::jsonb,'false'::jsonb) and l.limited is distinct from 'true'::jsonb and (l.engine='human' or (l.ruleset=$3 and l.scoped='true'::jsonb))",
    values:[domains,depth,RULESET_VERSION]
  };
}
