import { expect, test } from "@playwright/test";

import { smokeEnv } from "./support/env";

// There is no dedicated health route; GET /config/bootstrap is the public, unauthenticated,
// pre-sign-in endpoint (services/platform/config/src/modules/config/actions/api.action.ts), so it doubles as the probe.
test("API health: the public bootstrap endpoint answers 200 with JSON", async ({ request }) => {
  const res = await request.get(`${smokeEnv().SMOKE_API_URL}/config/bootstrap`, {
    params: { platform: "web", version: "1.0.0" },
  });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("json");
});

test("API rejects an unauthenticated read of a private route", async ({ request }) => {
  expect((await request.get(`${smokeEnv().SMOKE_API_URL}/me/config`)).status()).toBe(401);
});
