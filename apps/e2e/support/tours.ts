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

/**
 * Drop a saved language / digits choice from the persona (the local database outlives a run),
 * so every test starts in English unless it picks Arabic itself.
 */
export async function resetLocale(request: APIRequestContext): Promise<void> {
  for (const key of ["appearance.locale", "appearance.digits"]) {
    const r = await request.delete(`${API_URL}/settings/values`, {
      headers: { "Idempotency-Key": `e2e-locale-${randomUUID()}` },
      params: { scope: "user", key },
    });
    if (!r.ok()) throw new Error(`reset ${key}: ${r.status()} ${await r.text()}`);
  }
}

/**
 * "What's new" (row 15.49) opens a modal once per release over the page under test, whatever
 * `tours.autoplay` says, and the modal hides the page from every role locator. Record it as seen
 * for the signed-in persona (the `tours.seen` record the dialog itself writes), keeping the rest.
 */
export async function markWhatsNewSeen(request: APIRequestContext): Promise<void> {
  const r = await request.get(`${API_URL}/settings/effective?scope=user`);
  if (!r.ok()) throw new Error(`settings/effective: ${r.status()} ${await r.text()}`);
  const { entries } = (await r.json()) as { entries: { key: string; value: unknown }[] };
  const current = entries.find((e) => e.key === "tours.seen")?.value as
    | { seen?: Record<string, unknown> }
    | undefined;
  // A release number above any real one, so a later release stays seen for the suite too.
  const record = { version: 1_000_000, outcome: "completed", at: new Date().toISOString() };
  const w = await request.put(`${API_URL}/settings/values`, {
    headers: { "Idempotency-Key": `e2e-whats-new-${randomUUID()}` },
    data: {
      scope: "user",
      key: "tours.seen",
      value: { v: 1, seen: { ...current?.seen, "whats-new": record } },
    },
  });
  if (!w.ok()) throw new Error(`tours.seen (what's new): ${w.status()} ${await w.text()}`);
}
