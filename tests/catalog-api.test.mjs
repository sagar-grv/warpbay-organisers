import test from 'node:test';
import assert from 'node:assert/strict';
import {GET} from '../app/api/catalog/route.js';
import {queue} from '../lib/screen-storage.js';
import {signGoogle} from '../lib/session.js';
import {buildCatalog} from '../lib/lead-catalog.js';

test('catalog API entry point enforces permissions, bounded exports and resource errors',async()=>{
 const keys=['SCREEN_DATABASE_URL','STORAGE','VERCEL','SCREEN_FREE_MODE','QUEUE_FILE','APP_PASSWORD','CRON_SECRET','ADMIN_EMAILS'];
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));let db;
 try{
  for(const k of keys)delete process.env[k];Object.assign(process.env,{QUEUE_FILE:':memory:',APP_PASSWORD:'local-test-only',CRON_SECRET:'local-cron-only',ADMIN_EMAILS:'owner@example.test'});
  const cookie='wb_session='+await signGoogle('owner@example.test');
  const req=(query='',headers={cookie})=>new Request('http://localhost/api/catalog'+query,{headers});
  assert.equal((await GET(req('',{}))).status,401);
  assert.equal((await GET(req('?export=csv',{}))).status,401);
  assert.equal((await GET(req('?export=csv',{authorization:'Bearer local-cron-only'}))).status,200); // system secret may export for production verification
  assert.equal((await GET(req('?export=bad'))).status,400);
  db=await queue();const lead=buildCatalog([{jobId:'local',jobName:'Fixture',jobAt:new Date().toISOString(),at:new Date().toISOString(),url:'https://fixture.test/',status:'done',r:{organizer:true,fields:{company:'=evil',email:'team@fixture.test'},fieldSources:{email:'https://fixture.test/contact'}}}])[0];
  db.catalogPage=async()=>({rows:[lead],page:0,total:1,summary:{unique:1}});
  db.catalogExport=async q=>({rows:[lead],page:q.page,total:2001});
  const page=await GET(req());assert.equal(page.status,200);assert.equal((await page.json()).exportPageSize,1000);
  const csv=await GET(req('?export=csv&page=1'));assert.equal(csv.status,200);assert.equal(csv.headers.get('x-export-page'),'1');assert.match(csv.headers.get('content-disposition'),/part-2.csv/);assert.match(await csv.text(),/'=evil/);
  assert.equal((await GET(req('?export=xlsx'))).status,200);
  db.catalogPage=async()=>({rows:[],oversized:true});assert.equal((await GET(req())).status,413);
  db.catalogPage=async()=>{throw Object.assign(new Error('timeout'),{code:'57014'});};assert.equal((await GET(req())).status,503);
  db.reserveApi=async()=>false;assert.equal((await GET(req())).status,429);
 }finally{db?.close();for(const [k,v] of Object.entries(before)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
