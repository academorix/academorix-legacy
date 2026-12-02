/**
 * The Apps store catalogue's view of the ONE status source (ACA-2603, CTO ruling 3, 29 Nov 2026):
 * whether an app is Live, Beta or Coming in an environment. No app's status is written anywhere;
 * the source is `addOnStatus` / `connectionStatus` in `src/constants/marketing/content/apps-store.constant.ts`, the
 * same functions the store home's shelves read, and this module only names an app by its row.
 *
 * In order (both inside the source):
 *   1. the landing's own answer, the one its "Coming" badges show: for an add-on, the add-on page's
 *      status (the Ops status record's chip when the website endpoint answered, then the owner's
 *      Live list, then the price book's launch state); for a provider, the integrations
 *      directory's status (Live or Coming), which is where Accounting and the support desks are
 *      Coming;
 *   2. the app's pilot switch (`pilotFlag` of its row, a key of `@academorix/api`
 *      `FLAG_CATALOGUE`): wherever it is off, the app is Coming. The switch's value is the
 *      catalogue default for the environment, then the global override when a reader has one
 *      (`layerFlags`), so an app goes live with its switch and with nothing else. Payments, the
 *      Ads connector, Live streaming, Payroll and WPS and the Branded store app have their own
 *      switches (off in production); Wearables and Footbar read the module switch the console
 *      reads (`wearables`, off for the pilot).
 *
 * Pure: the Ops record and the flag overrides are handed in, so the generator, the tests and the
 * store's pages ask the same function.
 */
import type { AppEnv, OverrideMap } from "@academorix/api";

import { INTEGRATION_DIRECTORY } from "../../components/land/sections/integrations/catalogue";
import {
  addOnLandingStatus,
  addOnStatus,
  connectionLandingStatus,
  connectionStatus,
  type StatusRecord,
} from "../../constants/marketing/content/apps-store.constant";
import type { StoreAppRef, StoreAppStatus } from "./catalogue-model.function";

export { pilotFlagOn, pilotSwitchOf } from "../../constants/marketing/content/apps-store.constant";

/** What the status source reads besides the app itself. */
export interface StoreStatusInputs {
  /** The Ops status record (`GET /website/public/status`), when the endpoint answered. */
  record?: StatusRecord | null;
  /** The flag catalogue's global overrides, when the reader has them (`config`'s global layer). */
  flagOverrides?: OverrideMap | null;
}

const directoryEntry = (slug: string) => INTEGRATION_DIRECTORY.find((d) => d.slug === slug);

/** The landing's own answer for an app, before its switch; null when it lists none. */
export function landingStatus(
  ref: StoreAppRef,
  record: StatusRecord | null = null,
): StoreAppStatus | null {
  if (ref.kind === "addOn") return addOnLandingStatus(ref.id, record);
  const e = directoryEntry(ref.slug);
  return e ? connectionLandingStatus(e) : null;
}

/** The app's status in an environment; null when the landing lists none (never shown). */
export function storeAppStatus(
  ref: StoreAppRef,
  env: AppEnv,
  inputs: StoreStatusInputs = {},
): StoreAppStatus | null {
  const at = { env, flagOverrides: inputs.flagOverrides ?? null };
  if (ref.kind === "addOn") return addOnStatus(ref.id, inputs.record ?? null, at);
  const e = directoryEntry(ref.slug);
  return e ? connectionStatus(e, at) : null;
}
