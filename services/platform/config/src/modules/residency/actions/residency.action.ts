/**
 * `GET /platform/residency` (ACA-3137 wave h3, CTO 3 Dec 2026): where academy data is served from now.
 * PUBLIC by design: the landing's /trust reads it at request time (ISR, a few minutes) to show the true
 * active region; it carries no personal data, no tenant data and no hostname, reads no cookie, bearer
 * or AuthData, and answers every caller the same (no tenant, so no isolation question). See
 * ../functions/residency-response.function.ts for the body and the caching.
 */
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { currentRegion } from "#lib/env-config";
import { currentInterimRegion, readSelfhostRegion } from "#lib/residency-interim";

import {
  residencyResponse,
  residencyUnavailable,
  type ResidencyServed,
} from "../functions/residency-response.function";

function serve(): ResidencyServed {
  try {
    return residencyResponse({
      active: currentInterimRegion(),
      region: currentRegion(),
      envName: appMeta().environment.name,
      hostRegion: readSelfhostRegion(),
    });
  } catch (e) {
    error("residency status unavailable", { err: e instanceof Error ? e.name : "unknown" });
    return residencyUnavailable();
  }
}

/** `GET /platform/residency` — the public residency status (see the file header). */
export const residency = api.raw(
  { expose: true, auth: false, method: "GET", path: "/platform/residency", sensitive: true },
  async (_req, res) => {
    const s = serve();
    res.writeHead(s.status, s.headers);
    res.end(s.body);
  },
);
