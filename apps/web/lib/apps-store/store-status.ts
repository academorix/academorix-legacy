/**
 * The Apps store's ONE status source (ACA-2603, CTO ruling 3, 29 Nov 2026): whether an app is Live,
 * Beta or Coming in an environment. No app's status is written anywhere; this function reads it.
 *
 * In order:
 *   1. the app's pilot switch (`pilotFlag`, a key of `@academorix/api` `FLAG_CATALOGUE`): wherever
 *      it is off, the app is Coming. The switch's value is the catalogue default for the
 *      environment, then the global override when a reader has one (`layerFlags`), so an app goes
 *      live with its switch and with nothing else. Payments, the Ads connector, Live streaming,
 *      Payroll and WPS and the Branded store app have their own switches (off in production);
 *      Wearables reads the module switch the console reads (`wearables`, off for the pilot);
 *   2. the landing's own answer, the one its "Coming" badges show: for an add-on, `addOnStatus`
 *      (the Ops status record's chip when the website endpoint answered, then the owner's Live
 *      list, then the price book's launch state); for a provider, the integrations directory's
 *      status (Live or Coming), which is where Accounting and the support desks are Coming.
 *
 * Pure: the Ops record and the flag overrides are handed in, so the generator, the tests and the
 * store's pages ask the same function.
 */
import {
  FLAG_CATALOGUE,
  isFlagKey,
  layerFlags,
  type AppEnv,
  type OverrideMap,
} from "@academorix/api";

import { INTEGRATION_DIRECTORY } from "../../components/land/sections/integrations/catalogue";
import { addOnStatus, type StatusRecord } from "../marketing/content/apps-store";
import type { StoreAppRef, StoreAppStatus } from "./catalogue-model";

/** What the status source reads besides the app itself. */
export interface StoreStatusInputs {
  /** The Ops status record (`GET /website/public/status`), when the endpoint answered. */
  record?: StatusRecord | null;
  /** The flag catalogue's global overrides, when the reader has them (`config`'s global layer). */
  flagOverrides?: OverrideMap | null;
}

/** The switch's value in an environment: the catalogue default, then the global override. */
export function pilotFlagOn(
  key: string,
  env: AppEnv,
  overrides: OverrideMap | null = null,
): boolean {
  if (!isFlagKey(key)) return false;
  const values = layerFlags(FLAG_CATALOGUE, env, overrides ? { global: overrides } : {});
  return values[key] === true;
}

/** The landing's own answer for an app, before any switch; null when it lists none. */
export function landingStatus(
  ref: StoreAppRef,
  record: StatusRecord | null = null,
): StoreAppStatus | null {
  if (ref.kind === "addOn") return addOnStatus(ref.id, record);
  const e = INTEGRATION_DIRECTORY.find((d) => d.slug === ref.slug);
  if (!e) return null;
  return e.status === "live" ? "live" : "coming";
}

/** The app's status in an environment; null when the landing lists none (never shown). */
export function storeAppStatus(
  ref: StoreAppRef,
  pilotFlag: string | null,
  env: AppEnv,
  inputs: StoreStatusInputs = {},
): StoreAppStatus | null {
  const landing = landingStatus(ref, inputs.record ?? null);
  if (landing === null) return null;
  if (pilotFlag !== null && !pilotFlagOn(pilotFlag, env, inputs.flagOverrides ?? null))
    return "coming";
  return landing;
}
