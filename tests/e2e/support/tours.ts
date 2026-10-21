import { randomUUID } from "node:crypto";

import type { APIRequestContext } from "@playwright/test";

import { API_URL } from "../api/support/env";

/**
 * Walkthrough tours (spec 053) autoplay a section's story on its first visit, over the page
 * under test. The journeys turn them off per persona (the user-scope `tours.autoplay` setting,
 * as Preferences does); walkthroughs.spec turns them back on for itself.
 */
export async function setToursAutoplay(request: APIRequestContext, on: boolean): Promise<void> {
  const r = await request.put(`${API_URL}/settings/values`, {
    headers: { "Idempotency-Key": `e2e-tours-${randomUUID()}` },
    data: { scope: "user", key: "tours.autoplay", value: on },
  });
  if (!r.ok()) throw new Error(`tours.autoplay=${on}: ${r.status()} ${await r.text()}`);
}
