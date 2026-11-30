import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createHttpClient } from "../client";
import { SCENARIOS } from "../contract-scenarios";
import { replayFetch, type Recording } from "../recording";

/*
 * Http contract test against the recorded backend. Each scenario (`contract-scenarios.ts`) runs
 * the http adapter — routes, composition, unwrapping: the real code path — over a fetch that
 * replays what the real backend answered when `smoke:http --record` last ran. Every method a
 * scenario uses must be served over http (never "not available") and must answer.
 *
 * Refresh the recordings after a backend change:  pnpm --filter @academorix/api smoke:http --record
 */

const here = dirname(fileURLToPath(import.meta.url));
const recorded = (name: string) => resolve(here, "..", "__recorded__", `${name}.json`);
const noSleep = { sleep: async () => undefined, random: () => 0.5 };

describe("http contract (recorded backend)", () => {
  for (const sc of SCENARIOS) {
    const file = recorded(sc.name);
    it.skipIf(!existsSync(file))(`${sc.name}: every method answers over http`, async () => {
      const rec = JSON.parse(readFileSync(file, "utf8")) as Recording;
      const http = createHttpClient({
        baseURL: "http://recorded.test",
        auth: { kind: "bearer", token: async () => "recorded" },
        fetch: replayFetch(rec),
        retry: noSleep,
        now: () => rec.now,
      });
      const out = await sc.run(http, { now: rec.now });
      expect(Object.keys(out).length).toBeGreaterThan(0);
      const answered = Object.entries(out);
      for (const [method] of answered.filter(([name]) => name in http.backing))
        expect(http.backing[method], `${method} is served over http`).toBe("http");
      for (const [method, value] of answered)
        expect(value, `${method} answered`).not.toBeUndefined();
    });
  }
});
