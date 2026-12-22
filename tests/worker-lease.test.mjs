import assert from "node:assert/strict";
import {test} from "node:test";
import {openQueue} from "../lib/screen-queue.js";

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

