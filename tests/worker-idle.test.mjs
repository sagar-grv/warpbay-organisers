import assert from "node:assert/strict";
import {test} from "node:test";
import {workerIdleExpired} from "../lib/worker-idle.js";

test("scheduled worker idle timeout is configurable and disabled by default",()=>{
  assert.equal(workerIdleExpired(1000,15999,15),false);
  assert.equal(workerIdleExpired(1000,16000,15),true);
  assert.equal(workerIdleExpired(1000,999999,undefined),false);
  assert.equal(workerIdleExpired(1000,999999,0),false);
});

