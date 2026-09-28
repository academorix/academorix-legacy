"use client";

import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";

/**
 * The one client the web app talks to — the in-memory fixture adapter today
 * (Elite Sports Academy), the Encore adapter later behind the same interface.
 * Created in the browser only; server components never import it.
 */
export const api: AcademorixClient = createFixtureClient({ latencyMs: 250 });
