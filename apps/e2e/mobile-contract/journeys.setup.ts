import { test as setup } from "@playwright/test";

import { asRecord, type ApiClient } from "../api/support/api-client";
import { isLocalApi } from "../api/support/env";
import { signInAs } from "../api/support/personas";
import {
  describeMissing,
  JOURNEY_ACCOUNTS,
  SEED_EXPECTATIONS,
  type JourneyAccount,
} from "./seed-expectations";

/*
 * `mobile-journeys-setup` (spec 050 task 4.5): before the contract specs or a Maestro run, check
 * the seeded backend has every item in seed-expectations.ts and fail once, naming each missing
 * item (Requirement 8.6). Request context only; local backend through POST /dev/sign-in.
 */
setup.skip(!isLocalApi, "signs in through POST /dev/sign-in, local backend only");

setup("the seed has what the mobile journeys need", async () => {
  setup.setTimeout(180_000);
  const clients = new Map<string, Promise<ApiClient>>();
  const as = (email: string) => {
    let c = clients.get(email);
    if (!c) {
      c = signInAs(email).then((s) => s.client);
      clients.set(email, c);
    }
    return c;
  };

  const now = new Date();
  const failures: { account: JourneyAccount; needs: string; found: string }[] = [];
  try {
    for (const x of SEED_EXPECTATIONS) {
      let found: string | null;
      try {
        const client = await as(JOURNEY_ACCOUNTS[x.account]);
        const me = asRecord((await client.get("/identity/me")).json);
        found = await x.check({ client, me, now, as });
      } catch (e) {
        found = e instanceof Error ? e.message : String(e);
      }
      if (found !== null) failures.push({ account: x.account, needs: x.needs, found });
    }
  } finally {
    await Promise.all(
      [...clients.values()].map((c) => c.then((x) => x.dispose()).catch(() => undefined)),
    );
  }
  if (failures.length) throw new Error(describeMissing(failures));
});
