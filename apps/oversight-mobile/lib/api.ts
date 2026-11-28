import type { OversightApi } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";

/*
 * The one place the app builds its client, and the only file allowed to import an adapter
 * (`scripts/check-no-fixtures.mjs`). Screens use the hooks of `@academorix/oversight-api/react` and
 * never know which adapter answers.
 *
 * Today: the sample world (the fixture adapter), as the Oversight beta demo runs on the web. Demo
 * writes stay in memory for the life of the app (`storage: null`): the phone keeps no named record
 * on its disk (REMAINING-TASKS 21.6: "no named records on a phone unless the owner says so"). What
 * the phone keeps (the outbox, the synced records, files to send) is the data layer's, in the
 * encrypted store (`lib/data/`), and the demo runs it with the fake device services.
 */
export const api: OversightApi = createFixtureOversightApi({
  storage: null,
  // The demo's idle end waits for the shell's keep-alive, as on the web (lib/backend.ts there).
  idleTimeout: false,
  latencyMs: [120, 260],
});

/** The client is the demo's (it has the demo extension): the device services are the fakes. */
export const API_IS_DEMO = api.demo !== null;
