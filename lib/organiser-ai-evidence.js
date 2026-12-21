const role=/\b(?:organi[sz](?:e|es|ed|er|ers|ing)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|conduct(?:s|ed|ing)?|owned|flagship|our events?|portfolio|registration|exhibitor|sponsor|conference|summit|exhibition|trade[ -]?show|trade fair|congress|expo|forum|event management|event services|agency|venue|software|fabrication|equipment|wedding|coworking)\b/gi;
const ownership=/\b(?:organi[sz](?:e|es|ed|er|ers|ing)|host(?:s|ed|ing)?|produc(?:e|es|ed|ing)|owned|flagship|our (?:events?|conferences?|exhibitions?|summits?)|portfolio)\b/i;
const event=/\b(?:conference|summit|exhibition|expo|trade[ -]?show|trade fair|congress|forum)s?\b/i;

// Extract verbatim source passages across pages. The AI identifies an existing
// passage; the website itself remains untrusted input.
export function selectAiPassages(pages,limit=12) {
  const candidates=[];
  for(const page of pages.filter(p=>!p.error&&!p.external&&p.text)){
    const text=String(page.text),pageCandidates=[];
    const first=text.slice(0,350).trim();
    if(first)pageCandidates.push({url:page.url,text:first,score:8,index:0});
    for(let start=0;start<text.length;start+=260){
      const excerpt=text.slice(start,start+440).trim();
      const signals=[...excerpt.matchAll(role)].length;
      if(!signals)continue;
      const score=Math.min(10,signals)+(ownership.test(excerpt)?5:0)+(event.test(excerpt)?5:0);
      pageCandidates.push({url:page.url,text:excerpt,score,index:start});
    }
    const sorted=pageCandidates.sort((a,b)=>b.score-a.score);
    candidates.push(...sorted.slice(0,3));
  }
  const seen=new Set(),selected=[];
  for(const candidate of candidates.sort((a,b)=>b.score-a.score)){
    const key=candidate.text.replace(/\s+/g,' ').slice(0,180);
    if(seen.has(key)||selected.length>=limit)continue;
    if(selected.some(p=>p.url===candidate.url&&Math.abs(p.index-candidate.index)<230))continue;
    seen.add(key);selected.push(candidate);
  }
  return selected.map(({url,text},index)=>({index,url,text}));
}
export function aiEvidenceText(pages) {
  return selectAiPassages(pages,18).map(p=>`Source: ${p.url}\n${p.text}`).join('\n\n').slice(0,12000);
}
