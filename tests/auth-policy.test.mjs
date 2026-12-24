import test from "node:test";
import assert from "node:assert/strict";
import { adminEmails, isAdminEmail } from "../lib/auth-policy.js";

test("emergency admin is included in the app admin policy", () => {
  const env = { ADMIN_EMAILS: " Owner@Example.com, ops@example.com ", EMERGENCY_ADMIN_EMAIL: "Emergency@Example.com" };
  assert.deepEqual([...adminEmails(env)].sort(), ["emergency@example.com", "ops@example.com", "owner@example.com"]);
  assert.equal(isAdminEmail("EMERGENCY@example.com", env), true);
  assert.equal(isAdminEmail("other@example.com", env), false);
});

test("empty admin settings grant no admin role", () => {
  assert.equal(adminEmails({}).size, 0);
});

