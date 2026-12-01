import type { DefinitionsFile } from "@academorix/settings";

import ai from "../../../../../ai/src/modules/ai/functions/settings-definitions.function";
import assistant from "../../../../../../academorix/insights/assistant/src/modules/sidekick/functions/settings.function";
import attendance from "../../../../../../academorix/operations/attendance/src/modules/attendance/attendance.settings";
import calendar from "../../../../../../academorix/operations/calendar-sync/src/modules/calendar_sync/functions/settings-definitions.function";
import commerce from "../../../../../../academorix/money/commerce/src/modules/settings/functions/settings-definitions.function";
import community from "../../../../../../academorix/comms/community/src/modules/community/functions/settings-definitions.function";
import config from "../../../../../config/src/modules/flags/functions/settings.function";
import facilities from "../../../../../../academorix/operations/facilities/src/modules/bookings/functions/settings-definitions.function";
import files from "../../../../../files/src/modules/files/functions/settings-definitions.function";
import development from "../../../../../../academorix/coaching/player-development/src/modules/development/functions/settings-definitions.function";
import documents from "../../../../../../academorix/care/documents/src/modules/documents/functions/settings-definitions.function";
import finance from "../../../../../../academorix/money/finance/src/modules/finance/functions/settings-definitions.function";
import forms from "../../../../../forms/src/modules/forms/functions/settings-definitions.function";
import frontdesk from "../../../../../../academorix/academy/reception/src/modules/reception/functions/settings-definitions.function";
import identity from "../../../../../identity/accounts/src/modules/identity/functions/settings.function";
import marketing from "../../../../../../academorix/comms/marketing/src/modules/campaigns/functions/settings-definitions.function";
import messaging from "../../../../../../academorix/comms/messaging/src/modules/messaging/functions/settings-definitions.function";
import notifications from "../../../../../notifications/src/modules/notifications/functions/settings-definitions.function";
import people from "../../../../../../academorix/academy/people/src/modules/athletes/functions/settings-definitions.function";
import safety from "../../../../../../academorix/care/safety/src/modules/safety_admin/functions/settings-definitions.function";
import scheduling from "../../../../../../academorix/operations/scheduling/src/modules/scheduling/functions/settings-definitions.function";
import studio from "../../../../../../academorix/coaching/studio/src/modules/event_maps/functions/settings-definitions.function";
import support from "../../../../../support/src/modules/support_chat/support_chat.settings";
import tenancy from "../../../../../identity/tenancy/src/modules/tenancy/functions/settings.function";
import verification from "../../../../../identity/verification/src/modules/cases/functions/settings-definitions.function";
import videoAnalysis from "../../../../../../academorix/coaching/video-analysis/src/modules/skills_challenges/functions/settings-definitions.function";
import workforce from "../../../../../../academorix/operations/shifts/src/modules/workforce/functions/settings-definitions.function";

/*
 * Every module's Definitions File (spec 049), each under the product that owns it. Data and
 * pure validators only — no Encore primitive — so this list is imported both by the Settings
 * Service (`registry.ts`) and by the build-time codegen (`scripts/settings-gen.ts`) without
 * crossing a service boundary.
 *
 * How a product registers its settings (lead ruling 19 Nov 2026, PL-8j / ACA-1024; README
 * "Products register their settings"): the product writes a Definitions File in its own service
 * folder, it is listed here once under that product, and it moves with its unit in the move
 * window. The platform keeps the store, the resolution chain, history and audit; there is no
 * runtime registration (R7). `product-registration.test.ts` holds each entry to the placement
 * table (`packages/academorix/cli/src/config/structure/product-units.json`) and each key prefix to one product.
 *
 * Adding a module: write `services/<svc>/settings-definitions.ts` with `defineSettings`, add one
 * entry here under its product, run `pnpm academorix gen settings`, add the EN / AR labels.
 */

/** The product list of the placement table; the test keeps the two the same. */
export const SETTINGS_PRODUCTS = [
  "academorix",
  "platform",
  "pay",
  "studio",
  "sites",
  "shop",
  "showcase",
  "community",
  "desk",
  "oversight",
  "planner",
  "vision",
  "venue",
  "care",
  "competitions",
  "workforce",
  "id",
] as const;

export type SettingsProduct = (typeof SETTINGS_PRODUCTS)[number];

/** One product's Definitions File: the product, the unit (service folder) and the file. */
export interface ProductDefinitions {
  product: SettingsProduct;
  /** The unit path as the placement table keys it (`services/<area>/<service>`). */
  unit: string;
  file: DefinitionsFile;
}

export const PRODUCT_DEFINITIONS: readonly ProductDefinitions[] = [
  { product: "platform", unit: "services/platform/identity/accounts", file: identity },
  { product: "platform", unit: "services/platform/identity/tenancy", file: tenancy },
  { product: "platform", unit: "services/platform/config", file: config },
  { product: "platform", unit: "services/platform/support", file: support },
  { product: "academorix", unit: "services/academorix/comms/marketing", file: marketing },
  { product: "academorix", unit: "services/academorix/money/commerce", file: commerce },
  { product: "academorix", unit: "services/academorix/academy/people", file: people },
  { product: "academorix", unit: "services/academorix/comms/messaging", file: messaging },
  { product: "community", unit: "services/academorix/comms/community", file: community },
  { product: "desk", unit: "services/academorix/academy/reception", file: frontdesk },
  { product: "academorix", unit: "services/academorix/operations/scheduling", file: scheduling },
  { product: "academorix", unit: "services/academorix/operations/attendance", file: attendance },
  { product: "platform", unit: "services/platform/notifications", file: notifications },
  { product: "venue", unit: "services/academorix/operations/facilities", file: facilities },
  { product: "studio", unit: "services/academorix/coaching/studio", file: studio },
  { product: "academorix", unit: "services/academorix/coaching/player-development", file: development },
  { product: "platform", unit: "services/platform/ai", file: ai },
  // Sidekick preferences, AI permissions and auto stories' stories.autoPublishScoreCards.
  { product: "academorix", unit: "services/academorix/insights/assistant", file: assistant },
  { product: "academorix", unit: "services/academorix/money/finance", file: finance },
  { product: "care", unit: "services/academorix/care/safety", file: safety },
  // Document expiry reminder days (ACA-1867).
  { product: "care", unit: "services/academorix/care/documents", file: documents },
  { product: "academorix", unit: "services/academorix/operations/calendar-sync", file: calendar },
  { product: "vision", unit: "services/academorix/coaching/video-analysis", file: videoAnalysis },
  // sites.forms.botCheck (ACA-1059).
  { product: "platform", unit: "services/platform/forms", file: forms },
  // Not in the placement table yet (`UNPLACED_UNITS` in the test); its own product by name.
  { product: "workforce", unit: "services/academorix/operations/shifts", file: workforce },
  // KYC / KYB policy (ACA-704, ID-D18).
  { product: "platform", unit: "services/platform/identity/verification", file: verification },
  // C-12's object_cleanup stuck threshold (platform only).
  { product: "platform", unit: "services/platform/files", file: files },
];

/** Every Definitions File, in registration order (the Registry and the codegen read this). */
export const DEFINITION_FILES: readonly DefinitionsFile[] = PRODUCT_DEFINITIONS.map(
  (entry) => entry.file,
);
