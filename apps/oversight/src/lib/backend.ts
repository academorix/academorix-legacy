import {
  composeOversightApi,
  readOversightSwitches,
  type OversightApi,
} from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";
import { createHttpOversightApi } from "@academorix/oversight-api/http";

/*
 * The one place the app builds its client, and the only file allowed to import the fixture
 * adapter (scripts/check-no-fixtures.mjs). Each domain reads its switch:
 * `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture|http` (default `fixture`). Screens use the hooks of
 * `@academorix/oversight-api/react` and never know which adapter answers.
 */

function demoStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked storage: demo writes last for this page
  }
}

export const api: OversightApi = composeOversightApi(
  {
    fixture: createFixtureOversightApi({ storage: demoStorage() }),
    http: createHttpOversightApi({ baseUrl: "/api" }),
  },
  readOversightSwitches(import.meta.env),
);
