import test from "node:test";
import assert from "node:assert/strict";
import {queueScan} from "../lib/runner.js";

test("production screening dispatches main workflow, legacy calls keep their own worker",async()=>{
 const oldFetch=globalThis.fetch, old={...process.env};const calls=[];
 try{
  process.env.GITHUB_DISPATCH_TOKEN="test-token";process.env.VERCEL_ENV="production";delete process.env.GITHUB_REF_NAME;delete process.env.SCREEN_EXTERNAL_WORKER;
  globalThis.fetch=async(url,opts)=>{calls.push({url,opts});return opts?.method==="POST"?{status:204}:{ok:true,json:async()=>({workflow_runs:[]})};};
  const id="00000000-0000-0000-0000-000000000001";
  assert.equal((await queueScan({jobId:id})).queued,true);
  assert.match(calls.at(-1).url,/\/workflows\/llm-worker\.yml\/dispatches$/);assert.equal(JSON.parse(calls.at(-1).opts.body).inputs.depth,undefined);assert.equal(JSON.parse(calls.at(-1).opts.body).ref,"main");
  assert.equal(JSON.parse(calls.at(-1).opts.body).inputs.job,id);
  assert.equal((await queueScan({why:"enrich"})).queued,true);assert.match(calls.at(-1).url,/\/workflows\/legacy-scan\.yml\/dispatches$/);
  process.env.SCREEN_EXTERNAL_WORKER="1";const n=calls.length;
  assert.equal((await queueScan({jobId:id})).runner,"external-worker");assert.equal(calls.length,n);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in old))delete process.env[k];for(const [k,v] of Object.entries(old))process.env[k]=v;}
});
