import type { OversightApi } from "../contracts/api";
import { academiesFixture } from "./academies";
import { casesFixture } from "./cases";
import { entitiesFixture } from "./entities";
import { inspectionsFixture } from "./inspections";
import { mapFixture } from "./map";
import { overviewFixture } from "./overview";
import { FixtureRuntime, type FixtureOptions } from "./runtime";
import { demoFixture, sessionFixture } from "./session";

export type { FixtureOptions, StorageLike } from "./runtime";

/**
 * The demo adapter: the invented sample world behind the real contract. It behaves like the
 * server (session, reach, suppression, latency, errors, saved writes), so a screen built on it
 * needs no change when its domain is switched to the HTTP adapter. Never imported by a screen:
 * only the app's `lib/backend.ts` builds it.
 */
export function createFixtureOversightApi(options: FixtureOptions = {}): OversightApi {
  const rt = new FixtureRuntime(options);
  return {
    ...sessionFixture(rt),
    ...overviewFixture(rt),
    ...mapFixture(rt),
    ...entitiesFixture(rt),
    ...academiesFixture(rt),
    ...inspectionsFixture(rt),
    ...casesFixture(rt),
    demo: demoFixture(rt),
  };
}
