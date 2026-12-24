import test from "node:test";
import assert from "node:assert/strict";
import { token, whoami } from "../lib/session.js";

test("emergency admin password session has the admin role", async t => {
  const keys = ["APP_PASSWORD", "CRON_SECRET", "EMERGENCY_ADMIN_EMAIL", "ADMIN_EMAILS"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.APP_PASSWORD = "local-test-password";
  process.env.CRON_SECRET = "local-test-cron";
  process.env.EMERGENCY_ADMIN_EMAIL = "Emergency@Example.com";
  process.env.ADMIN_EMAILS = "owner@example.com";

  const cookie = await token(process.env.APP_PASSWORD);
  const request = new Request("http://localhost/api/users", { headers: { cookie: `wb_session=${cookie}` } });
  assert.deepEqual(await whoami(request), { email: "emergency@example.com", admin: true });
});

