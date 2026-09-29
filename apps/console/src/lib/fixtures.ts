import {
  createFixtureClient,
  isFixtureAcademySpec,
  type FixtureAcademySpec,
} from "@academorix/api/fixtures";
import type { AcademorixClient } from "@academorix/api";
import type { IdentityClient } from "@academorix/identity";
import {
  createFixtureIdentityClient,
  createMagicLinkOutbox,
  workspaceBySlug,
} from "@academorix/identity/fixtures";
import { localStorageTokenStore } from "@academorix/identity/web";

/*
 * Everything in the console that runs on demo data, in ONE module. It is imported only behind
 * `__FIXTURES__` (false in staging / production builds — vite.config.ts), so those bundles
 * contain none of it: not the fixture world, not the demo identity, not the demo workspaces.
 */

/** Self-serve sign-up in fixture mode keeps the new academy's spec here (see api.ts). */
const FIXTURE_ACADEMY_KEY = "academorix.console.fixture-academy";

function readFixtureAcademy(): FixtureAcademySpec | undefined {
  try {
    const raw = window.localStorage.getItem(FIXTURE_ACADEMY_KEY);
    const spec: unknown = raw ? JSON.parse(raw) : null;
    return isFixtureAcademySpec(spec) ? spec : undefined;
  } catch {
    return undefined; // blocked storage or a corrupt value: the demo academy
  }
}

function storeFixtureAcademy(spec: FixtureAcademySpec) {
  try {
    window.localStorage.setItem(FIXTURE_ACADEMY_KEY, JSON.stringify(spec));
  } catch {
    /* blocked storage — the new academy lasts until the next load */
  }
}

/** The console's demo adapter (created on demand: the live adapter's shadow doesn't need it). */
export const createFixtureApi = (): AcademorixClient =>
  createFixtureClient({
    latencyMs: 250,
    academy: readFixtureAcademy(),
    onAcademyCreated: storeFixtureAcademy,
  });

/** A light client for the live adapter's shadow (no latency). */
export const shadowFixture = (): AcademorixClient => createFixtureClient({ latencyMs: 0 });

export const magicLinkOutbox = createMagicLinkOutbox();

/** Where the fixture identity keeps the demo session token (localStorage). */
export const fixtureTokenStore = localStorageTokenStore("academorix.console.token");

export const fixtureIdentity = (api: AcademorixClient): IdentityClient =>
  createFixtureIdentityClient(
    { api },
    { surface: "console", tokenStore: fixtureTokenStore, outbox: magicLinkOutbox },
  );

export { workspaceBySlug as fixtureWorkspaceBySlug };
