import type { AcademorixClient } from "@academorix/api";
import { createUnavailableClient } from "@academorix/api/http";

import { CONFIG_ERROR } from "./config";
import type * as FixturesModule from "./fixtures";
import type { LiveBackend } from "./live";

/**
 * The one client the console talks to.
 *
 *   development (default)  the in-memory fixture adapter (Elite Sports Academy demo). With
 *                          `VITE_API_MODE=http` + `VITE_API_URL`, the Encore adapter (`./live`):
 *                          each method from its endpoint where one exists, from the fixture
 *                          otherwise.
 *   staging / production   `VITE_APP_ENV=staging|production` builds are http and `strict`: a
 *                          method without an endpoint is a clear "not available" error, never
 *                          demo data, and `__FIXTURES__` is false so the fixture code isn't in
 *                          the bundle at all (`./fixtures` is dead code the bundler drops).
 *
 * `installBackend()` runs once, from `main.tsx`, BEFORE the first render; `api`, `liveBackend`
 * and `fixtures` are live bindings that hold their real values from then on. It is an async
 * function called from a plain statement, never a top-level `await`: the live and fixture
 * chunks import shared code from the entry chunk, and a top-level await in the entry would
 * deadlock that cycle in a production build (the page stays blank).
 *
 * The comparisons below are replaced at build time, so a build drops what it doesn't use.
 */

/** The live backend (API origin, http client, Better Auth identity) — null on fixtures. */
export let liveBackend: LiveBackend | null = null;

/** The demo-data module — present only in builds that allow fixtures, and only when not live. */
export let fixtures: typeof FixturesModule | null = null;

/** Until `installBackend()` resolves this refuses everything; a strict build with no backend keeps it. */
export let api: AcademorixClient = createUnavailableClient("The API isn't ready yet.");

export const FIXTURE_ACADEMY_KEY = "academorix.console.fixture-academy";

export async function installBackend(): Promise<void> {
  liveBackend =
    import.meta.env.VITE_API_MODE === "http" ? await (await import("./live")).createLive() : null;
  fixtures = __FIXTURES__ && !liveBackend ? await import("./fixtures") : null;
  // A strict build without a backend gets a client that refuses everything (the app renders
  // `CONFIG_ERROR` instead — see `AppRoot`), never a fixture.
  api =
    liveBackend?.api ??
    fixtures?.createFixtureApi() ??
    createUnavailableClient(CONFIG_ERROR ?? "No backend is configured for this build.");
}

/** Forget the self-served fixture academy (sign-out). No-op against a live backend. */
export function clearFixtureAcademy() {
  if (liveBackend) return;
  try {
    window.localStorage.removeItem(FIXTURE_ACADEMY_KEY);
  } catch {
    /* blocked storage */
  }
}
