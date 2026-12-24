import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {catalogStatement,postgresCatalog} from '../lib/catalog-postgres.js';
import {buildCatalog,catalogPage,catalogQuery,CATALOG_EXPORT_SIZE} from '../lib/lead-catalog.js';
const q=catalogQuery(new URLSearchParams());
const now=new Date('2026-12-24T10:00:00Z');
const normalize=v=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==null&&x!==undefined).map(([k,x])=>[k,k==='jobAt'?new Date(x).toISOString():normalize(x)])):v;

test('SQL catalog binds filters, bounds transfers and never selects raw page evidence',()=>{
 const query=catalogStatement({...q,search:"x' OR true --"},{now});
 assert.ok(!query.text.includes("x' OR true"));assert.equal(query.values[5],"x' OR true --");
 assert.equal(query.values[7],25);assert.equal(query.values[8],140000);
 assert.equal(catalogStatement(q,{exporting:true,now}).values[7],CATALOG_EXPORT_SIZE);
 assert.match(query.text,/payload\.oversized/);assert.match(query.text,/limit \$8 offset/);
 assert.ok(!query.text.includes('t.result as r'));assert.ok(!query.text.includes("t.result->'pages'"));
});
test('catalog uses read-only transaction, timeout, rollback and releases connection',async()=>{
 const calls=[];const client={query:async s=>{calls.push(s);if(typeof s==='object')throw Object.assign(new Error('timeout'),{code:'57014'});return {rows:[]};},release:()=>calls.push('release')};
 await assert.rejects(postgresCatalog({connect:async()=>client},q),{code:'57014'});
 assert.equal(calls[0],'begin read only');assert.equal(calls[1],"set local statement_timeout='8s'");assert.deepEqual(calls.slice(-2),['rollback','release']);
});

// Optional local SQL integration, deliberately never uses a production DB URL.
// Set CATALOG_PGLITE_MODULE to an isolated PGlite module path to run.
test('local PostgreSQL semantic parity, filtered paging and 50k synthetic scaling',{skip:!process.env.CATALOG_PGLITE_MODULE,timeout:120000},async()=>{
 const {PGlite}=await import(pathToFileURL(process.env.CATALOG_PGLITE_MODULE).href);const db=new PGlite();
 try{
 await db.exec('create table screen_jobs(id text primary key,name text,at timestamptz,state text); create table screen_tasks(job_id text,url text,status text,at timestamptz,result jsonb);');
 const fixtures=[];
 const add=(id,domain,organizer,extra={},at='2026-12-22T10:00:00Z')=>fixtures.push({jobId:id,jobName:id,jobAt:at,at,url:`https://${domain}/`,status:'done',r:{organizer,fields:{company:'Conference '+domain,email:'team@'+domain,city:'Pune'},fieldSources:{email:`https://${domain}/contact`},...extra}});
 add('old','manual.test',true);add('human','manual.test',false,{engine:'human',reviewedAt:'2026-12-23T00:00:00Z'});add('new','manual.test',true,{},'2026-12-24T00:00:00Z');
 add('old','unknown.test',true);add('new','unknown.test',null,{},'2026-12-24T00:00:00Z');
 add('old','stage.test',true,{stage:'Contacted',stageUpdatedAt:'2026-12-23T00:00:00Z'});add('new','stage.test',true,{},'2026-12-24T00:00:00Z');
 add('old','keyword.test',false,{keywordQualification:{matched:true,matches:[{keyword:'Register Now',source:'https://keyword.test/'}]}});
 add('old','events.test',true,{discoveredEvents:[{name:'Expo',date:'2027-01-01',source:'https://events.test/',owned:true},{name:'Summit',date:'22 January 2027',source:'https://events.test/',ownershipVerified:false},{name:'Invalid',date:'2027-02-30',source:'https://events.test/'},{name:'Missing',date:'2027',source:'https://events.test/'}]});
 add('stale','stale.test',true,{},'2025-01-01T00:00:00Z');
 for(let i=0;i<60;i++)add('old','page'+i+'.test',i%3===0?null:i%3===1?true:false);
 await db.query(`insert into screen_jobs select distinct on (x->>'jobId') x->>'jobId',x->>'jobName',(x->>'jobAt')::timestamptz,'active' from jsonb_array_elements($1) x order by x->>'jobId',(x->>'jobAt')::timestamptz desc`,[JSON.stringify(fixtures)]);
 // Shared jobs have a shared creation date, exactly as in the production schema.
 const jobs=(await db.query('select id,at from screen_jobs')).rows;for(const f of fixtures)f.jobAt=jobs.find(j=>j.id===f.jobId).at;
 await db.query(`insert into screen_tasks select x->>'jobId',x->>'url',x->>'status',(x->>'at')::timestamptz,x->'r' from jsonb_array_elements($1) x`,[JSON.stringify(fixtures)]);
 const leads=buildCatalog(fixtures,{now:+now});
 for(const filter of [{},{category:'ready'},{category:'keyword'},{category:'conflict'},{upcoming:true},{search:'register'},{geo:'pune'},{page:2},{page:999}]){
  const options={...q,...filter},sql=catalogStatement(options,{now}),actual=(await db.query(sql.text,sql.values)).rows[0],expected=catalogPage(leads,options);
  assert.equal(actual.total,expected.total);assert.equal(actual.page,expected.page);assert.deepEqual(actual.summary,expected.summary);
  assert.deepEqual(normalize(actual.rows),normalize(expected.rows));
 }
 await db.exec('truncate screen_tasks;truncate screen_jobs;');
 await db.exec("insert into screen_jobs values('scale','scale','2026-12-22T10:00:00Z','active')");
 for(const count of [10000,50000]){
  await db.exec('truncate screen_tasks');
  await db.query(`insert into screen_tasks select 'scale','https://domain'||(n%10000)||'.test/'||n,'done','2026-12-22T10:00:00Z',jsonb_build_object('organizer',true,'fields',jsonb_build_object('company','Company '||(n%10000),'email','contact@example.test'),'fieldSources',jsonb_build_object('email','https://example.test/contact')) from generate_series(1,$1::int) n`,[count]);
  await db.exec('analyze screen_tasks; analyze screen_jobs;');const sql=catalogStatement(q,{now});const start=performance.now(),data=(await db.query(sql.text,sql.values)).rows[0],elapsedMs=Math.round(performance.now()-start);
  assert.equal(data.total,10000);assert.equal(data.rows.length,25);assert.equal(data.summary.observations,count);assert.equal(data.oversized,false);
  console.log('catalog SQL local benchmark',JSON.stringify({observations:count,unique:data.total,returned:data.rows.length,bytes:Buffer.byteLength(JSON.stringify(data)),elapsedMs}));
 }
 }finally{await db.close();}
});
