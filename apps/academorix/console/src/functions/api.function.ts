import type { AcademorixClient } from "@academorix/api";
import { createUnavailableClient } from "@academorix/api/http";

import { CONFIG_ERROR } from "./config.function";
import { createLive, type LiveBackend } from "./live.function";

/**
 * The one client the console talks to: the Encore API of this build's environment
 * (`VITE_APP_ENV` → `VITE_API_URL`, local Encore by default in development). There is no demo
 * data: a method without an endpoint answers "not available", and a build without a usable API
 * origin gets a client that refuses everything while `AppRoot` shows `CONFIG_ERROR`.
 *
 * `installBackend()` runs once, from `main.tsx`, BEFORE the first render; `api` and `backend`
 * are live bindings that hold their real values from then on.
 */

/** The backend (API origin, http client, Better Auth identity) — null when misconfigured. */
export let backend: LiveBackend | null = null;

/** Until `installBackend()` runs this refuses everything; a misconfigured build keeps it. */
export let api: AcademorixClient = createUnavailableClient("The API isn't ready yet.");

export function installBackend(): void {
  backend = createLive();
  api =
    backend?.api ??
    createUnavailableClient(CONFIG_ERROR ?? "No backend is configured for this build.");
}
