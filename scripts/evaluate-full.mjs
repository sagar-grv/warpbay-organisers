import {readFileSync,appendFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import * as XLSX from 'xlsx';
import {normalize,FIELDS} from '../lib/screen-shared.js';
import {jobScan,evaluateEvidence} from '../lib/jobscan.js';
import {closeScreenBrowser} from '../lib/screen-crawl.js';
import {aiConfigured} from '../lib/screen-ai.js';
import {referenceLabel,selectAiPilot} from '../lib/ai-evaluation.js';

const baseDir=new URL('../data/evaluation/full-icp/',import.meta.url);
const aiRequested=process.argv.includes('--ai');
const aiLimitArg=process.argv.find(arg=>arg.startsWith('--ai-limit='));
const aiLimit=aiLimitArg?Number(aiLimitArg.slice('--ai-limit='.length)):null;
if(aiLimitArg&&(!Number.isInteger(aiLimit)||aiLimit<1))throw new Error('--ai-limit must be a positive integer');
if(aiLimitArg&&!aiRequested)throw new Error('--ai-limit requires --ai');
if(aiRequested&&!aiConfigured())throw new Error('AI evaluation requested, but no NVIDIA, Gemini or compatible provider credential is configured');
if(aiRequested)process.env.SCREEN_AI_SEMANTIC='1';
const targetPass=process.argv.includes('--target-pass')||aiRequested;
const targetComparison=process.argv.includes('--compare-target-saved');
const multiAttempt=process.argv.includes('--target-multi-attempt');
const savedComparison=multiAttempt||targetComparison||process.argv.includes('--compare-saved');
const dir=new URL(aiRequested?aiLimit?`target-ai-pilot-${aiLimit}/`:'target-ai/':multiAttempt?'target-multi-attempt/':targetComparison?'target-saved-evidence/':targetPass?'target-pass/':savedComparison?'recall-saved-evidence/':process.argv.includes('--recall-pass')?'recall-pass/':'./',baseDir);
mkdirSync(dir,{recursive:true});
const workbook=XLSX.read(readFileSync(new URL('../data/ICP.xlsx',import.meta.url)));
const csvWorkbook=XLSX.read(readFileSync(new URL('../data/ICP - Clean Data.csv',import.meta.url)));
const mixed=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
const clean=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[1]],{header:1}).slice(1);
const csv=XLSX.utils.sheet_to_json(csvWorkbook.Sheets[csvWorkbook.SheetNames[0]],{header:1}).slice(1);
const domains=new Map();
const invalid=[];
function add(value,source,label) {
  const url=normalize([value]).urls[0];if(!url){if(value)invalid.push({source,value});return;}
  const domain=new URL(url).hostname.replace(/^www\./,"");
  const current=domains.get(domain)||{domain,url,sources:[],labels:[],split:parseInt(createHash('sha256').update(domain).digest('hex').slice(0,4),16)%5===0?'holdout':'development'};
  if(new URL(current.url).pathname==='/'&&new URL(url).pathname!=='/')current.url=url;
  if(!current.sources.includes(source))current.sources.push(source);
  if(label&&!current.labels.includes(label))current.labels.push(label);
  domains.set(domain,current);
}
for(const row of mixed)add(row.URL,'mixed',row.Verdict);
for(const row of clean)add(row[2],'clean','Clean');
for(const row of csv)add(row[2],'csv','Clean');
const entries=[...domains.values()];
const manifest={inputRows:{mixed:mixed.length,clean:clean.length,csv:csv.length},unique:entries.length,invalid,entries};
writeFileSync(new URL('manifest.json',dir),JSON.stringify(manifest,null,2));
const recordsFile=new URL('crawl-results.jsonl',aiRequested?new URL('target-pass/',baseDir):multiAttempt?dir:targetComparison?new URL('recall-pass/',baseDir):savedComparison?baseDir:dir);
if(aiRequested&&!existsSync(recordsFile))throw new Error('AI evaluation requires saved baseline evidence. Run the full rules pass first.');
function readRecords(){
  if(!existsSync(recordsFile))return [];
  const lines=readFileSync(recordsFile,'utf8').split('\n').filter(Boolean),records=[];
  for(const [index,line] of lines.entries()){
    try{records.push(JSON.parse(line));}catch(error){
      if(index!==lines.length-1)throw error;
      console.warn('Skipped an interrupted final checkpoint line');
      if(!savedComparison&&!process.argv.includes('--report-only'))writeFileSync(recordsFile,records.map(record=>JSON.stringify(record)).join('\n')+'\n');
    }
  }
  return records;
}
if(!aiRequested&&!savedComparison&&!process.argv.includes('--report-only')) {
  const recovery=process.argv.includes('--recover');
  const saved=new Map(readRecords().map(r=>[r.domain,r]));
  const known=new Set(saved.keys());
  const recoveryFile=new URL('recovery-attempts.jsonl',dir);
  const attempted=new Set(existsSync(recoveryFile)?readFileSync(recoveryFile,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line).domain):[]);
  const recoverable=e=>{const old=saved.get(e.domain)?.result;return old?.failed&&(['network','timeout','tls'].includes(old.errorCategory)||(old.errorCategory==='dns'&&!/not found/i.test(old.error))||(old.errorCategory==='http'&&/HTTP (?:5\d\d|429)/.test(old.error)));};
    const priorCrawl=new Map(targetPass&&recovery?readFileSync(new URL('recall-pass/crawl-results.jsonl',baseDir),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)).map(row=>[row.domain,row.result]):[]);
  const pending=recovery?entries.filter(e=>recoverable(e)&&!attempted.has(e.domain)):entries.filter(e=>!known.has(e.domain));
  // Interleave development and holdout; every URL is screened, regardless of its label.
  const workers=Math.max(1,Math.min(20,Number(process.env.ICP_CONCURRENCY)||14));
  let next=0,completed=recovery?0:known.size,successful=0,failed=0;
  const total=recovery?pending.length:entries.length;
  const start=performance.now();
  console.log(`${recovery?"Recovery":"Full ICP"}: ${total} websites; ${workers} concurrent sites.`);
  async function work(){
    while(next<pending.length){
      const entry=pending[next++];let result;
      const priorSite=priorCrawl.get(entry.domain);
      const knownPage=recovery&&priorSite?.pageEvidence?.filter(p=>!p.error&&!p.external&&p.text&&URL.canParse(p.url)&&new URL(p.url).hostname.replace(/^www\./,'')===entry.domain).sort((a,b)=>(b.text?.length||0)-(a.text?.length||0))[0];
      const scanUrl=knownPage&&new URL(knownPage.url).pathname!=='/'?knownPage.url:entry.url;
      try {result=await jobScan(scanUrl,{depth:2,mode:'rules',fields:FIELDS.map(f=>f[0])});}
      catch(e){result={failed:true,error:String(e.message).slice(0,200),errorCategory:'processing',pageEvidence:[]};}
      if(recovery){
        const prior=saved.get(entry.domain).result;
        appendFileSync(recoveryFile,JSON.stringify({domain:entry.domain,previousError:prior.error,failed:!!result.failed,error:result.error||""})+'\n');
        if(!result.failed)appendFileSync(recordsFile,JSON.stringify({...entry,recoveredFrom:prior.error,result})+'\n');
      }else appendFileSync(recordsFile,JSON.stringify({...entry,result})+'\n');
      completed++;if(result.failed)failed++;else successful++;
      if(completed%10===0||completed===total)console.log(JSON.stringify({completed,total,successful,failed,minutes:Math.round((performance.now()-start)/600)/100}));
    }
  }
  try{await Promise.all(Array.from({length:workers},()=>work()));}finally{await closeScreenBrowser();}
}
if(multiAttempt){
  const attempts=['recall-pass/','target-pass/'].map(folder=>new Map(readFileSync(new URL(folder+'crawl-results.jsonl',baseDir),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)).map(record=>[record.domain,record])));
  const merged=[];
  for(const entry of entries){
    const earlier=attempts[0].get(entry.domain),latest=attempts[1].get(entry.domain);
    if(!earlier||!latest)continue;
    const older=earlier.result,current=latest.result;
    const pages=new Map((current.pageEvidence||[]).map(page=>[page.url+'|'+page.external,page]));
    let priorPages=0;
    for(const page of older.pageEvidence||[]){
      if(page.error||page.external||!page.text||!URL.canParse(page.url)||new URL(page.url).hostname.replace(/^www\./,'')!==entry.domain)continue;
      const key=page.url+'|'+page.external;
      if(!pages.has(key)||pages.get(key).error){pages.set(key,page);priorPages++;}
    }
    const result=priorPages?{...current,failed:false,pageEvidence:[...pages.values()]}:current;
    merged.push({...entry,result,recoveredFrom:latest.recoveredFrom||(current.failed&&priorPages?'Prior same-day readable snapshot':''),priorPages});
  }
  writeFileSync(recordsFile,merged.map(record=>JSON.stringify(record)).join('\n')+'\n');
}
const stored=readRecords();
if(aiRequested&&stored.length<entries.length)throw new Error(`AI evaluation needs a complete rules baseline (${stored.length}/${entries.length} saved sites).`);
const aiPilot=aiRequested&&aiLimit!==null?selectAiPilot(stored,aiLimit):null;
if(aiRequested&&aiLimit!==null&&!aiPilot.size)throw new Error('No labelled, readable, unresolved baseline sites are available for the AI pilot.');
const results=[];
const recordMap=new Map(stored.map(r=>[r.domain,r]));
for(const entry of entries){
  const stored=recordMap.get(entry.domain); if(!stored)continue;
  const old=stored.result;
  // Re-evaluation uses the same stored pages, so tuning the classifier never repeats the crawl.
  const useAi=aiRequested&&(!aiPilot||aiPilot.has(entry.domain));
  const checkpoint=new URL('ai-'+createHash('sha256').update(JSON.stringify([entry.domain,old.pageEvidence,process.env.NVIDIA_MODELS,process.version])).digest('hex')+'.json',dir);
  const cached=useAi&&existsSync(checkpoint)?JSON.parse(readFileSync(checkpoint,'utf8')):null;
  const updated=cached??(old.pageEvidence?.length&&!old.failed?await evaluateEvidence(old.pageEvidence,{mode:useAi?'hybrid':'rules',fields:FIELDS.map(f=>f[0])}):old);
  if(useAi&&!cached)writeFileSync(checkpoint,JSON.stringify(updated));
  const pages=old.pageEvidence||[];
  results.push({...entry,result:updated,original:old.organizer??null,recoveredFrom:stored.recoveredFrom||"",priorPages:stored.priorPages||0,elapsedMs:old.durationMs||0,rendered:old.rendered||false,extraPages:old.extraPages||0,readPages:pages.filter(p=>!p.error&&!p.external&&p.text?.trim()).length,pages});
}
function summarize(rows){
  const counts={verified:0,notOrganizer:0,review:0,failed:0,readable:0,redirectOrEmpty:0,contact:0,upcoming:0};const failures={};const coverage={};
  for(const r of rows){const o=r.result;if(o.failed){counts.failed++;const category=o.errorCategory||'unknown';failures[category]=(failures[category]||0)+1;}else if(o.organizer===true)counts.verified++;else if(o.organizer===false)counts.notOrganizer++;else counts.review++;
    if(r.readPages)counts.readable++;else if(!o.failed)counts.redirectOrEmpty++;
    if(o.fields?.email||o.fields?.phone)counts.contact++;if(o.upcomingEvents?.length)counts.upcoming++;
    for(const [key,value] of Object.entries(o.fields||{}))if(value)coverage[key]=(coverage[key]||0)+1;
  }
  return {total:rows.length,...counts,failureCategories:failures,fieldCoverage:coverage};
}
function metrics(rows){
  const count={tp:0,fp:0,tn:0,fn:0,positiveReview:0,negativeReview:0,positiveFailed:0,negativeFailed:0};
  for(const r of rows){const expected=referenceLabel(r.labels);if(expected===null)continue;const result=r.result;if(result.failed)count[expected?'positiveFailed':'negativeFailed']++;else if(result.organizer===null)count[expected?'positiveReview':'negativeReview']++;else count[expected?(result.organizer?'tp':'fn'):(result.organizer?'fp':'tn')]++;}
  const positives=count.tp+count.fn+count.positiveReview+count.positiveFailed;
  return {...count,positives,precision:count.tp+count.fp?count.tp/(count.tp+count.fp):null,recall:positives?count.tp/positives:null};
}
const priorMap=new Map();for(const row of stored)if(!priorMap.has(row.domain))priorMap.set(row.domain,row);
const baseline=results.map(r=>{const result=priorMap.get(r.domain).result;return {...r,result,readPages:(result.pageEvidence||[]).filter(p=>!p.error&&!p.external&&p.text?.trim()).length};});
const priorReleaseFile=new URL(targetPass||targetComparison||multiAttempt?'before-target-summary.json':'before-recall-summary.json',baseDir);
const previousRelease=dir.href!==baseDir.href&&existsSync(priorReleaseFile)?JSON.parse(readFileSync(priorReleaseFile,'utf8')):null;
const previousWorkbookFile=new URL(targetPass||targetComparison||multiAttempt?'before-target-results.xlsx':'before-recall-results.xlsx',baseDir);
const previousRows=previousRelease&&existsSync(previousWorkbookFile)?XLSX.utils.sheet_to_json(XLSX.read(readFileSync(previousWorkbookFile)).Sheets['All websites']):[];
const previousStatuses=new Map(previousRows.filter(row=>URL.canParse(row.URL||'')).map(row=>[new URL(row.URL).hostname.replace(/^www\./,''),row.Result]));
const isNewVerified=r=>r.result.organizer===true&&previousStatuses.has(r.domain)&&previousStatuses.get(r.domain)!=='Verified';
const summary={expected:entries.length,completed:results.length,recovered:results.filter(r=>r.recoveredFrom).length,previousRelease:previousRelease?{all:previousRelease.all,reference:previousRelease.reference}:undefined,extendedSites:results.filter(r=>r.extraPages>0).length,extraPages:results.reduce((n,r)=>n+r.extraPages,0),newlyVerified:previousStatuses.size?results.filter(isNewVerified).length:undefined,baseline:{all:summarize(baseline),reference:metrics(baseline),holdout:metrics(baseline.filter(r=>r.split==='holdout'))},inputRows:manifest.inputRows,invalid:invalid.length,all:summarize(results),clean:summarize(results.filter(r=>r.labels.includes('Clean'))),mixed:summarize(results.filter(r=>r.sources.includes('mixed'))),reference:{all:metrics(results),holdout:metrics(results.filter(r=>r.split==='holdout')),development:metrics(results.filter(r=>r.split==='development'))},priorSnapshotSites:multiAttempt?results.filter(r=>r.priorPages).length:undefined,note:(multiAttempt?'Diagnostic only: combines current and prior same-day first-party evidence snapshots, not a standalone fresh scan. ':'')+'Historical labels are provisional; conflicting clean vs No labels excluded. Failed and unverified positives count against recall. No live AI provider used.'};
 if(aiRequested){
  const selected=aiPilot||null;
  const candidateRows=results.filter(row=>!selected||selected.has(row.domain));
  const baselineRows=baseline.filter(row=>!selected||selected.has(row.domain));
  const selectedBaseline=metrics(baselineRows),selectedWithAi=metrics(candidateRows);
  const benchmarkBaseline=summary.baseline.reference,benchmarkWithAi=summary.reference.all;
  summary.ai={scope:selected?'stratified pilot on saved readable evidence':'all unresolved saved evidence',selectedSites:selected?.size??null,providerResponses:candidateRows.filter(row=>row.result.engine==='ai'||row.result.ai?.failed||row.result.ai?.unsupported).length,failures:candidateRows.filter(row=>row.result.ai?.failed).length,unsupported:candidateRows.filter(row=>row.result.ai?.unsupported).length,semanticOwners:candidateRows.filter(row=>row.result.evidence?.role?.some(e=>e.kind==='ai_semantic_ownership')).length,pilotComparison:selected?{selectedBaseline,selectedWithAi,benchmarkBaseline,benchmarkWithAi,expandOnlyIfBothImprove:benchmarkWithAi.precision>benchmarkBaseline.precision&&benchmarkWithAi.recall>benchmarkBaseline.recall}:undefined};
  summary.note='Historical labels are provisional. AI ran only on unresolved rule cases and accepted organiser claims required high certainty, exact first-party quotes, and event corroboration.';
 }
writeFileSync(new URL('summary.json',dir),JSON.stringify(summary,null,2));
const safe=v=>{const text=String(v??"");return /^[=+\-@\t\r]/.test(text)?"'"+text:text;};
const esc=v=>'"'+safe(v).replaceAll('"','""')+'"';
const columns=['URL','Reference labels','Validation split','Result','Reason','Failure category','Readable pages','Recovered after initial failure',...FIELDS.map(f=>f[1]),'Confidence','ICP score','Source URLs','Supporting evidence','Additional pages','Previous result','Prior snapshot pages'];
const dataRows=results.map(r=>{const o=r.result;const status=o.failed?'Failed':o.organizer===true?'Verified':o.organizer===false?'Not organiser':'Needs review';return [r.url,r.labels.join(' / '),r.split,status,o.error||o.reason,o.errorCategory||'',r.readPages,r.recoveredFrom,...FIELDS.map(([key])=>o.fields?.[key]||''),o.confidence??'',o.score??'',(o.evidence?.pages||[]).join(' | '),(o.evidence?.role||[]).map(e=>e.url+' '+e.excerpt).join(' | '),r.extraPages,previousStatuses.get(r.domain)||'',r.priorPages];});
writeFileSync(new URL('results.csv',dir),'\ufeff'+[columns,...dataRows].map(row=>row.map(esc).join(',')).join('\r\n'));
const report=XLSX.utils.book_new();
const overview=[['Full ICP screening evaluation',''],['Input mixed rows',manifest.inputRows.mixed],['Input clean rows',manifest.inputRows.clean],['Unique submitted sites',entries.length],['Completed attempts',results.length],['Technical failures recovered',summary.recovered],['Sites with extra internal-page search',summary.extendedSites],['Additional pages',summary.extraPages],['Readable own-site content',summary.all.readable],['Verified organisers',summary.all.verified],['Not organisers',summary.all.notOrganizer],['Needs review',summary.all.review],['Failed',summary.all.failed],['Verified reference precision',summary.reference.all.precision],['Reference recall (including unresolved/failed)',summary.reference.all.recall],['Holdout reference precision',summary.reference.holdout.precision],['Holdout reference recall',summary.reference.holdout.recall],['Baseline reference precision',summary.baseline.reference.precision],['Initial-pass reference recall',summary.baseline.reference.recall],['Reference note',summary.note]];
if(aiRequested){overview.push(['AI selected sites',summary.ai.selectedSites??'all unresolved'],['AI provider responses',summary.ai.providerResponses],['AI failures',summary.ai.failures],['AI unsupported answers',summary.ai.unsupported],['AI accepted semantic owner claims',summary.ai.semanticOwners]);if(summary.ai.pilotComparison)overview.push(['Pilot subset baseline precision',summary.ai.pilotComparison.selectedBaseline.precision],['Pilot subset AI precision',summary.ai.pilotComparison.selectedWithAi.precision],['Pilot benchmark baseline precision',summary.ai.pilotComparison.benchmarkBaseline.precision],['Pilot benchmark AI precision',summary.ai.pilotComparison.benchmarkWithAi.precision],['Pilot benchmark baseline recall',summary.ai.pilotComparison.benchmarkBaseline.recall],['Pilot benchmark AI recall',summary.ai.pilotComparison.benchmarkWithAi.recall],['Proceed to full AI evaluation',summary.ai.pilotComparison.expandOnlyIfBothImprove]);}
if(previousRelease)overview.push(['Previous release precision',previousRelease.reference.all.precision],['Previous release recall',previousRelease.reference.all.recall],['Newly verified websites',summary.newlyVerified]);
const addSheet=(name,rows)=>{
  const sheet=XLSX.utils.aoa_to_sheet(rows.map(row=>row.map(value=>typeof value==='number'?value:safe(value).slice(0,32000))));
  sheet['!cols']=rows[0].map((value,index)=>({wch:index===0?40:index===4?44:Math.min(26,Math.max(14,String(value).length+2))}));
  if(rows.length>1)sheet['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:rows.length-1,c:rows[0].length-1}})};
  XLSX.utils.book_append_sheet(report,sheet,name);
};
addSheet('Summary',overview);
addSheet('All websites',[columns,...dataRows]);
for(const [status,name] of [['Verified','Verified leads'],['Not organiser','Not organisers'],['Needs review','Needs review'],['Failed','Failed websites']])addSheet(name,[columns,...dataRows.filter(row=>row[3]===status)]);
if(previousStatuses.size)addSheet('Newly verified',[columns,...dataRows.filter((row,index)=>isNewVerified(results[index]))]);
addSheet('Reference disagreements',[columns,...dataRows.filter((row,index)=>row[3]==='Verified'&&results[index].labels.includes('No')&&!results[index].labels.includes('Clean'))]);
writeFileSync(new URL('ICP-full-results.xlsx',dir),XLSX.write(report,{type:'buffer',bookType:'xlsx'}));
console.log(JSON.stringify(summary,null,2));

