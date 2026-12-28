import test from "node:test";
import assert from "node:assert/strict";
import {FREE_CEILINGS,validateResourcePatch,reserveProductRead,productResourceStatus,jsonWithinLimit,freeMode} from "../lib/resource-guard.js";
import {requireProductPermission} from "../lib/product-access.js";
test("free resource limits accept pause and lower ceilings, reject invalid or paid overshoot",()=>{
 assert.deepEqual(validateResourcePatch({paused:true,dailyAttempts:25,monthlyResponseBytes:0}),{paused:true,dailyAttempts:25,monthlyResponseBytes:0});
 for(const input of [{dailyAttempts:201},{monthlyAttempts:2501},{maxDbBytes:350000001},{maxPending:0},{paused:"false"},{dailyRequests:1.5},{extra:true}])assert.throws(()=>validateResourcePatch(input));
 assert.equal(FREE_CEILINGS.maxPending,10000);
});
test("resource ledger fails closed, rejects oversized reservation and reports blocked API",async()=>{
 assert.equal(await reserveProductRead({reserveApi:async()=>true},150000),null);
 assert.equal((await reserveProductRead({reserveApi:async()=>false},150000)).status,429);
 assert.equal((await reserveProductRead({reserveApi:async()=>{throw Error()}},150000)).status,503);
 assert.equal((await reserveProductRead({reserveApi:async()=>true},3500001)).status,413);
 const result=await productResourceStatus({resourceStatus:async()=>({policy:{paused:true},usage:{pending:4},blocked:["paused"],canScan:false})});
 assert.equal(result.canScan,false);assert.equal(result.aiEnabled,false);assert.equal(result.ceilings.dailyAttempts,200);
 assert.equal(jsonWithinLimit({value:"é"},10),false);
});
test("trusted cron has only read, scan and export, not admin or review permissions",async()=>{
 const old=process.env.CRON_SECRET;process.env.CRON_SECRET="test-scope";
 try{
  const req=new Request("http://localhost/api/jobs",{headers:{authorization:"Bearer test-scope"}});
  assert.equal((await requireProductPermission(req,"read")).user.role,"system");
  assert.equal((await requireProductPermission(req,"scan")).error,null);
  assert.equal((await requireProductPermission(req,"export")).error,null);
  assert.deepEqual((await requireProductPermission(req,"export")).user.permissions,["read","scan","export"]);
  for(const permission of ["review","admin"])assert.equal((await requireProductPermission(req,permission)).error.status,401);
 }finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old;}
});
test("hosted free mode cannot enable external AI by setting an API key",async()=>{
 const old=process.env.VERCEL, key=process.env.NVIDIA_API_KEY;
 process.env.VERCEL="1";process.env.NVIDIA_API_KEY="dummy-test-token";
 try{assert.equal(freeMode(),true);const {aiConfigured}=await import("../lib/screen-ai.js");assert.equal(aiConfigured(),false);}
 finally{if(old===undefined)delete process.env.VERCEL;else process.env.VERCEL=old;if(key===undefined)delete process.env.NVIDIA_API_KEY;else process.env.NVIDIA_API_KEY=key;}
});
