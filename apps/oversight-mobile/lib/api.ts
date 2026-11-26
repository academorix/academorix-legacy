import type { OversightApi } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";

/*
 * The one place the app builds its client, and the only file allowed to import an adapter
 * (`scripts/check-no-fixtures.mjs`). Screens use the hooks of `@academorix/oversight-api/react` and
 * never know which adapter answers.
 *
 * Today: the sample world (the fixture adapter), as the Oversight beta demo runs on the web. Demo
 * writes stay in memory for the life of the app (`storage: null`): the phone keeps no named record
 * on its disk (REMAINING-TASKS 21.6: "no named records on a phone unless the owner says so"). The
 * HTTP adapter and the encrypted store are M1 (ACA-1327).
 */
export const api: OversightApi = createFixtureOversightApi({
  storage: null,
  // The demo's idle end waits for the shell's keep-alive, as on the web (lib/backend.ts there).
  idleTimeout: false,
  latencyMs: [120, 260],
});
