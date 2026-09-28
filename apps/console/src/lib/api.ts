import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";

/**
 * The one client the console talks to. Default: the in-memory fixture adapter (Elite Sports
 * Academy). With `VITE_API_MODE=http` + `VITE_API_URL`, the Encore adapter (`./live`), which
 * serves each method from its endpoint where one exists and from the fixture otherwise.
 * The comparison below is replaced at build time, so a fixture build drops `./live` entirely.
 */
const live = import.meta.env.VITE_API_MODE === "http" ? (await import("./live")).backend : null;

/** The live backend (API origin, http client, Better Auth identity) — null on fixtures. */
export const liveBackend = live;

export const api: AcademorixClient = live?.api ?? createFixtureClient({ latencyMs: 250 });
