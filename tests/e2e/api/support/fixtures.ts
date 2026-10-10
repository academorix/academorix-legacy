/* oxlint-disable no-empty-pattern -- Playwright fixtures must destructure their first argument */
import { test as base } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { ApiClient } from "./api-client";
import { Cleanup } from "./create";
import { API_URL, isLocalApi } from "./env";
import { anonymous, PERSONAS, type PersonaKey, signInAs, signInAsTenantB } from "./personas";
import type { IdPool } from "./synth";

/*
 * The test object for the API project.
 *
 *   as("owner")   a signed-in client for a persona, acting in Elite (cached per worker)
 *   tenantB       the seeded owner acting in Ace Tennis Club (a different tenant)
 *   anon          no credentials
 *   ids           public ids harvested from the seeded world, by prefix (harvest.setup.ts)
 *   cleanup       a Cleanup that runs after each test; add undo steps as you create records
 */
interface TestFixtures {
  cleanup: Cleanup;
  localBackend: void;
}
interface WorkerFixtures {
  as: (persona: PersonaKey) => Promise<ApiClient>;
  tenantB: ApiClient;
  anon: ApiClient;
  /** A private owner session for sweeps, so a sign-out-like endpoint cannot end the shared ones. */
  sweepOwner: ApiClient;
  ids: IdPool;
}

export const IDS_FILE = fileURLToPath(new URL("../report/.cache/ids.json", import.meta.url));

export const test = base.extend<TestFixtures, WorkerFixtures>({
  localBackend: [
    async ({}, provide, testInfo) => {
      testInfo.skip(
        !isLocalApi,
        `${API_URL} is not a local backend: the seed and /dev/sign-in exist only locally`,
      );
      await provide();
    },
    { auto: true },
  ],
  cleanup: async ({}, provide, testInfo) => {
    const c = new Cleanup();
    await provide(c);
    const failures = await c.run();
    if (failures.length)
      testInfo.annotations.push({ type: "cleanup-failed", description: failures.join("; ") });
  },
  as: [
    async ({}, provide) => {
      const sessions = new Map<PersonaKey, Promise<ApiClient>>();
      await provide((p) => {
        if (!sessions.has(p))
          sessions.set(
            p,
            signInAs(PERSONAS[p]).then((s) => s.client),
          );
        return sessions.get(p) as Promise<ApiClient>;
      });
      await Promise.all(
        [...sessions.values()].map((s) => s.then((c) => c.dispose()).catch(() => {})),
      );
    },
    { scope: "worker" },
  ],
  tenantB: [
    async ({}, provide) => {
      const s = await signInAsTenantB();
      await provide(s.client);
      await s.client.dispose();
    },
    { scope: "worker" },
  ],
  sweepOwner: [
    async ({}, provide) => {
      const s = await signInAs(PERSONAS.owner);
      await provide(s.client);
      await s.client.dispose();
    },
    { scope: "worker" },
  ],
  anon: [
    async ({}, provide) => {
      const c = await anonymous();
      await provide(c);
      await c.dispose();
    },
    { scope: "worker" },
  ],
  ids: [
    async ({}, provide) => {
      await provide(
        existsSync(IDS_FILE) ? (JSON.parse(readFileSync(IDS_FILE, "utf8")) as IdPool) : {},
      );
    },
    { scope: "worker" },
  ],
});

export { expect } from "@playwright/test";
