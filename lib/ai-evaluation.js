import {createHash} from "node:crypto";

export function referenceLabel(labels=[]) {
  const values=new Set(labels);
  if(values.has("Clean")&&values.has("No"))return null;
  if(values.has("Clean")||values.has("Yes"))return true;
  if(values.has("No"))return false;
  return null;
}

export function selectAiPilot(entries,limit) {
  const size=Math.max(0,Math.floor(Number(limit)||0)),groups=new Map();
  const unique=new Map(entries.map(entry=>[entry.domain,entry]));
  for(const entry of unique.values()){
    const result=entry.result||{};
    if(result.failed||result.organizer!==null||!result.pageEvidence?.some(page=>!page.error&&!page.external&&page.text))continue;
    const label=referenceLabel(entry.labels||[]);
    if(label===null)continue;
    const key=`${label?"positive":"negative"}:${entry.split||"development"}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(entry);
  }
  for(const [key,rows] of groups)groups.set(key,rows.sort((a,b)=>{
    const hash=value=>createHash("sha256").update(`warpbay-ai-pilot-v1|${key}|${value.domain}`).digest("hex");
    return hash(a).localeCompare(hash(b));
  }));
  const keys=["positive:development","positive:holdout","negative:development","negative:holdout"].filter(key=>groups.has(key));
  const chosen=new Set();
  while(chosen.size<size&&keys.some(key=>groups.get(key).length)){
    for(const key of keys){
      const next=groups.get(key)?.shift();
      if(next)chosen.add(next.domain);
      if(chosen.size>=size)break;
    }
  }
  return chosen;
}

