import test from 'node:test';
import assert from 'node:assert/strict';
import {canRecoverWithCrawlee,recoverWithCrawlee} from '../lib/crawlee-fallback.js';
import {jobScan} from '../lib/jobscan.js';
const url='https://recovery.example/';
test('fallback never retries an access denial or readable site',()=>{
 assert.equal(canRecoverWithCrawlee([{ok:false,code:403,errorCategory:'http'}]),false);
 assert.equal(canRecoverWithCrawlee([{ok:false,code:429,errorCategory:'http'}]),false);
 assert.equal(canRecoverWithCrawlee([{ok:false,errorCategory:'robots'}]),false);
 assert.equal(canRecoverWithCrawlee([{ok:true},{ok:false,errorCategory:'network'}]),false);
 assert.equal(canRecoverWithCrawlee([{ok:false,errorCategory:'network'}]),true);
});
test('Crawlee recovery uses only same-site public page requests and retains event evidence',async()=>{
 const requests=[];const fetchPage=async(u)=>{requests.push(u);return {ok:true,url:u,html:u===url?'<a href="/events">Upcoming Events</a><a href="https://other.example/">Events</a>':'<h1>We organise exhibitions</h1>'};};
 const pages=await recoverWithCrawlee(url,{fetchPage,maxPages:3});
 assert.ok(pages.some(p=>p.url===url+'events'));assert.ok(requests.every(u=>u.startsWith(url)));
});
test('job uses secondary crawler after temporary errors without marking an unrelated site verified',async()=>{
 let calls=0;const fetchPage=async u=>{calls++;if(calls<=5)return {ok:false,url:u,code:0,err:'connection failure'};return {ok:true,url:u,html:'<title>Example events</title><p>We organise exhibitions</p>'};};
 const r=await jobScan(url,{depth:2,render:false,mode:'rules',fetchPage});
 assert.equal(r.organizer,true);assert.ok(r.recoveryPages>0);
});

test('concurrent fallback crawls retain independent queues and source domains',async()=>{
 const first='https://first.example/',second='https://second.example/';
 const run=u=>recoverWithCrawlee(u,{maxPages:2,fetchPage:async requested=>({ok:true,url:requested,html:requested===u?'<a href="/events">Events</a>':'<p>Our exhibitions</p>'})});
 const [a,b]=await Promise.all([run(first),run(second)]);
 assert.equal(a.length,2);assert.equal(b.length,2);assert.ok(a.every(p=>p.url.startsWith(first)));assert.ok(b.every(p=>p.url.startsWith(second)));
});
