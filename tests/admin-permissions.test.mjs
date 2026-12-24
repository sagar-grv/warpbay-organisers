import test from "node:test";
import assert from "node:assert/strict";
import {accountState,permissionsFor} from "../lib/access-policy.js";
test("existing allowlist additions default to viewer",()=>{
 const a=accountState([[" User@Example.com ","add"]]).get("user@example.com");
 assert.equal(a.role,"viewer");
 assert.deepEqual(permissionsFor(a.role),["read","export"]);
});
test("operator role requires an existing allowed account",()=>{
 assert.equal(accountState([["a@b.com","role:operator"]]).size,0);
 assert.equal(accountState([["a@b.com","add"],["a@b.com","role:operator"]]).get("a@b.com").role,"operator");
});
test("role event cannot resurrect revoked access and re-add resets role",()=>{
 assert.equal(accountState([["a@b.com","add"],["a@b.com","remove"],["a@b.com","role:operator"]]).size,0);
 assert.equal(accountState([["a@b.com","add"],["a@b.com","role:operator"],["a@b.com","remove"],["a@b.com","add"]]).get("a@b.com").role,"viewer");
});
test("unknown and admin role events never grant permissions",()=>{
 assert.equal(accountState([["a@b.com","nonsense"]]).size,0);
 assert.equal(accountState([["a@b.com","add"],["a@b.com","role:admin"]]).get("a@b.com").role,"viewer");
 assert.deepEqual(permissionsFor("nonsense"),[]);
 assert.equal(permissionsFor("operator").includes("admin"),false);
 assert.equal(permissionsFor("viewer").includes("scan"),false);
});
