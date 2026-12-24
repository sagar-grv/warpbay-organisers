import test from 'node:test';
import assert from 'node:assert/strict';
import {EVENT_QUALIFICATION_KEYWORDS,keywordQualification} from '../lib/keyword-qualification.js';
import {evaluateEvidence} from '../lib/jobscan.js';
import {resultQuery,pageResults,downloadTable,summarize} from '../lib/screen-shared.js';
import {scorePrivateModel,mlText} from '../lib/ml-review.js';
const url='https://event.example/';
test('all eight requested phrases qualify with an exact same-site source; third-party text does not',()=>{
 for(const keyword of EVENT_QUALIFICATION_KEYWORDS){const q=keywordQualification([{url,text:'  '+keyword.toUpperCase().replaceAll(' ','   ')+'  '}]);assert.ok(q.matched,keyword);assert.ok(q.matches.some(m=>m.keyword===keyword&&m.source===url),keyword);}
 assert.equal(keywordQualification([{url,text:'prevent something',external:false}]).matched,false);
 assert.equal(keywordQualification([{url,text:'Register Now',external:true},{url,text:'Events',error:'blocked'}]).matched,false);
});
test('keyword-only leads appear in Verified leads but do not become confirmed organisers or sales stage records',async()=>{
 const candidate=await evaluateEvidence([{url,text:'We provide event software. Upcoming Events. Register Now.',facts:{},events:[]}],{mode:'rules'});
 assert.equal(candidate.organizer,false);assert.ok(candidate.keywordQualification.matched);
 const a={url,status:'done',r:candidate},b={url:'https://owned.example/',status:'done',r:{organizer:true,keywordQualification:{matched:false,matches:[]}}};
 const jr={job:{total:2,fields:['company']},rows:[a,b]};const view=pageResults(jr,resultQuery(new URLSearchParams('view=sales')));
 assert.deepEqual(view.rows.map(x=>x.url),[b.url,a.url]);assert.equal(pageResults(jr,resultQuery(new URLSearchParams('view=sales&category=KEYWORD'))).totalMatching,1);
 assert.equal(pageResults(jr,resultQuery(new URLSearchParams('view=sales&stage=New'))).totalMatching,1);
 assert.equal(downloadTable(jr,'organizers').rows.length,1);const all=downloadTable(jr,'qualified_leads');assert.equal(all.rows.length,2);assert.ok(all.rows[0].includes('Keyword-qualified; ownership not verified'));assert.equal(downloadTable(jr,'keyword_leads').rows.length,1);assert.equal(summarize(jr.job,jr.rows).metrics.verifiedLeads,2);
});
test('portable offline logistic scorer normalizes TF-IDF and does not need private weights in CI',()=>{
 const fixture={vocabulary:{'event':0,'event expo':1},idf:[1,1],coefficients:[1,0],intercept:0,stopWords:[]};
 const p=[{url,text:'Event expo'}];assert.equal(mlText(p),'event expo');assert.ok(Math.abs(scorePrivateModel(p,fixture)-1/(1+Math.exp(-1/Math.sqrt(2))))<1e-12);
 assert.equal(scorePrivateModel(p,null),null);
});
