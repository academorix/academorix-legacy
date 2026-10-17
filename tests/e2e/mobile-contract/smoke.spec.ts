import { test, expect } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { isLocalApi } from "../api/support/env";
import { PERSONAS, signInAs } from "../api/support/personas";

/*
 * Spec 050 task 10.1: the mobile app's three personas can each read `GET /identity/me` and have an
 * active academy. Request context only, no browser. Local backend (`encore run`, seeded) via the
 * dev-only POST /dev/sign-in; password sign-in on staging is the follow-up in task 10.1.
 */
const MOBILE_PERSONAS = ["guardian", "coach", "athlete"] as const;

test.skip(!isLocalApi, "mobile-contract signs in through POST /dev/sign-in, local backend only");

for (const key of MOBILE_PERSONAS) {
  test(`${key} reads /identity/me with an active academy`, async () => {
    const { client } = await signInAs(PERSONAS[key]);
    const res = await client.get("/identity/me");
    expect(res.ok, `/identity/me as ${key}: ${res.status} ${res.code ?? ""}`).toBe(true);
    expect(asRecord(res.json).activeTenantId).toEqual(expect.any(String));
  });
}
