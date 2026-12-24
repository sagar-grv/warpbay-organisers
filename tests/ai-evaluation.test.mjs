import assert from "node:assert/strict";
import {test} from "node:test";
import {referenceLabel,selectAiPilot} from "../lib/ai-evaluation.js";

const row=(domain,labels,split="development",overrides={})=>({domain,labels,split,result:{organizer:null,pageEvidence:[{url:`https://${domain}/`,text:"Readable public evidence"}],...overrides}});

test("reference labels exclude contradictory Clean and No records",()=>{
  assert.equal(referenceLabel(["Yes"]),true);
  assert.equal(referenceLabel(["Clean"]),true);
  assert.equal(referenceLabel(["No"]),false);
  assert.equal(referenceLabel(["Clean","No"]),null);
});

test("AI pilot selection is deterministic, balanced by label and split, and limited",()=>{
  const rows=[
    ...Array.from({length:8},(_,i)=>row(`p${i}.test`,["Clean"],i%2?"holdout":"development")),
    ...Array.from({length:8},(_,i)=>row(`n${i}.test`,["No"],i%2?"holdout":"development")),
    row("failed.test",["Clean"],"holdout",{failed:true}),
    row("resolved.test",["No"],"holdout",{organizer:false}),
    row("unreadable.test",["Clean"],"holdout",{pageEvidence:[]}),
    row("ambiguous-label.test",["Clean","No"],"holdout"),
  ];
  const selected=selectAiPilot(rows,8);
  assert.equal(selected.size,8);
  assert.deepEqual(selected,selectAiPilot(rows,8));
  assert.deepEqual(selected,selectAiPilot([...rows,...rows],8));
  const chosen=rows.filter(x=>selected.has(x.domain));
  assert.equal(chosen.filter(x=>x.labels.includes("Clean")).length,4);
  assert.equal(chosen.filter(x=>x.labels.includes("No")).length,4);
  assert.equal(chosen.filter(x=>x.split==="holdout").length,4);
});

