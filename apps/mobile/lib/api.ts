import { createFixtureClient } from "@academorix/api/fixtures";
import type { AcademorixClient } from "@academorix/api";

/**
 * The one client the app talks to. Today it is the in-memory fixture adapter
 * (Elite Sports Academy); the Encore adapter replaces it behind the same
 * interface — screens never change.
 */
export const api: AcademorixClient = createFixtureClient({ latencyMs: 350 });
