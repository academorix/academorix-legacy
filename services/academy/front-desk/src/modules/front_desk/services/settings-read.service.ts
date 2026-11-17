// Academorix file contract:
// Purpose: settings read service, part of the front_desk module.
// Boundary: what settings-read.service declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fromPublicId, toPublicId } from "@academorix/db";
import { TILL_REVIEW_THRESHOLD_MINOR } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import type { SettingsChangedV1 } from "../../../../../../platform/settings/events";
import { DEFAULT_PICKUP_OFFLINE_FALLBACK } from "../front_desk.settings";

/*
 * `frontDesk.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
 * request's own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults
 * while the Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

/** The `settings-changed` handler (the subscription is generated into subscriptions.ts). */
export const onSettingsChanged = async (e: SettingsChangedV1) =>
  (await getClient()).invalidate(e.tenantId);

/** A stored value that isn't a whole, non-negative amount falls back to the default. */
export const reviewThresholdOf = (v: unknown): number =>
  Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : TILL_REVIEW_THRESHOLD_MINOR;

/** Absolute till variance (minor units) above which a close waits for a second person. */
export async function tillReviewThreshold(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "frontDesk.till.varianceReviewMinor");
  return reviewThresholdOf(v);
}

export const RECEIPT_PREFIX_KEY = "invoicing.numbering.receiptPrefix";

/**
 * The academy's receipt prefix (settings audit slice 2), read fresh at issue so a number follows
 * the saved value. Fails closed: a receipt number is never taken from guessed settings. The issued
 * number is stored on the movement, so a later prefix change never renumbers a receipt.
 */
export async function receiptPrefix(): Promise<string> {
  const { entries } = await settings.effectiveInternal({ scope: "tenant" });
  const v = entries.find((e) => e.key === RECEIPT_PREFIX_KEY)?.value;
  if (typeof v !== "string" || !v)
    throw APIError.unavailable("Receipt numbering settings are unavailable; try again");
  return v;
}

/**
 * `reception.checkin.requireCode` (spec 057 V.28) at the session's team node, so a branch
 * override applies; an unreadable node (an archived team) answers the academy's value.
 * shortcut: one settings read per desk check-in, uncached; cache per node if the desk gets busy.
 */
export async function checkInNeedsCode(tenantId: string, teamId: string): Promise<boolean> {
  try {
    const scope = `node:${toPublicId("scope", fromPublicId("team", teamId))}`;
    const { entries } = await settings.effectiveInternal({ scope });
    const e = entries.find((x) => x.key === "reception.checkin.requireCode");
    if (e) return e.value === true;
  } catch {
    // fall through to the academy's value
  }
  return (await (await getClient()).value(tenantId, "reception.checkin.requireCode")) === true;
}

export const PICKUP_OFFLINE_FALLBACK_KEY = "frontDesk.pickup.offlineFallback";

/** A stored value that isn't a non-empty text falls back to the default instruction. */
export const pickupFallbackOf = (v: unknown): string =>
  typeof v === "string" && v.trim() ? v.trim() : DEFAULT_PICKUP_OFFLINE_FALLBACK;

/**
 * The academy's written instruction for a desk that can't verify a pickup offline (spec 054
 * OD-5): the desk app shows it instead of queuing a release. Registry default while the
 * Settings Service is unreachable.
 */
export async function pickupOfflineFallback(tenantId: string): Promise<string> {
  return pickupFallbackOf(await (await getClient()).value(tenantId, PICKUP_OFFLINE_FALLBACK_KEY));
}
