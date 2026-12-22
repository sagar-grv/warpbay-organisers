import assert from "node:assert/strict";
import {test} from "node:test";
import {openQueue} from "../lib/screen-queue.js";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("screening worker lease is exclusive, renewable and owner-released",async()=>{
  const queue=openQueue(":memory:");
  try {
    assert.equal(queue.acquireWorkerLease("worker-a",1),true);
    assert.equal(queue.acquireWorkerLease("worker-b",1),false);
    assert.equal(queue.acquireWorkerLease("worker-a",2),true);
    assert.equal(queue.releaseWorkerLease("worker-b"),false);
    assert.equal(queue.acquireWorkerLease("worker-b",1),false);
    assert.equal(queue.releaseWorkerLease("worker-a"),true);
    assert.equal(queue.acquireWorkerLease("worker-b",1),true);
    await new Promise(resolve=>setTimeout(resolve,1100));
    assert.equal(queue.acquireWorkerLease("worker-a",1),true);
  }finally{queue.close();}
});

test("worker lease stays exclusive across independent local queue connections",()=>{
  const dir=mkdtempSync(join(tmpdir(),"wb-worker-lease-")),path=join(dir,"queue.sqlite");
  const first=openQueue(path),second=openQueue(path);
  try{
    assert.equal(first.acquireWorkerLease("worker-a",30),true);
    assert.equal(second.acquireWorkerLease("worker-b",30),false);
    assert.equal(second.acquireWorkerLease("worker-a",30),true);
    assert.equal(second.releaseWorkerLease("worker-b"),false);
    assert.equal(first.releaseWorkerLease("worker-a"),true);
    assert.equal(second.acquireWorkerLease("worker-b",30),true);
  }finally{first.close();second.close();rmSync(dir,{recursive:true,force:true});}
});
