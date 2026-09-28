
import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";

/**
 * The one client the console talks to — the in-memory fixture adapter today
 * (Elite Sports Academy), the Encore adapter later behind the same interface.
 */
export const api: AcademorixClient = createFixtureClient({ latencyMs: 250 });
