// Isolated test. No website requests or hosted storage.
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {normalize,FIELDS,MAX_URLS} from '../lib/screen-shared.js';
delete process.env.SCREEN_DATABASE_URL;
delete process.env.VERCEL;
process.env.STORAGE='local';
process.env.QUEUE_FILE=':memory:';
const {queue}=await import('../lib/screen-storage.js');
const {GET}=await import('../app/api/jobs/route.js');
const db=await queue();
const start=performance.now();
const {urls}=normalize(Array.from({length:MAX_URLS},(_,i)=>'https://demo'+i+'.test/'));
assert.equal(urls.length,MAX_URLS);
const id=db.create({name:'load',urls,depth:2,mode:'rules',conditions:'',fields:FIELDS.map(([k])=>k)});
const tasks=db.claim(MAX_URLS,id);
assert.equal(new Set(tasks.map(t=>t.url)).size,MAX_URLS);
for(const t of tasks)assert.ok(db.finish(t,{organizer:true,fields:{company:'Company '+t.url,website:t.url,event_city:'Pune'},upcomingEvents:[{name:'Expo',venue:'Hall',date:'2099-01-01'}],reason:'Synthetic test',evidence:{pages:[t.url],role:[{role:'organiser',excerpt:'We organise Expo',url:t.url}]}}));
console.log('10k local queue, claim and finish ms',Math.round(performance.now()-start));
for(const format of ['csv','xlsx']){
 const time=performance.now();
 const response=await GET(new Request('http://localhost/api/jobs?id='+id+'&export=all&format='+format));
 assert.equal(response.status,200);
 const bytes=Buffer.from(await response.arrayBuffer());
 const ms=Math.round(performance.now()-time);
 const book=XLSX.read(bytes,{type:'buffer'});
 const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
 assert.equal(rows.length,MAX_URLS);
 assert.equal(new Set(rows.map(r=>r['Submitted website'])).size,MAX_URLS);
 assert.equal(rows[0]['Event city'],'Pune');
 assert.match(rows[0]['Upcoming events'],/Expo/);
 console.log({format,ms,bytes:bytes.length,rows:rows.length});
}
db.close();
