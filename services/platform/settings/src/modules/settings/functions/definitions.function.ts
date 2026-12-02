import type { DefinitionsFile } from "@academorix/settings";

import ai from "../../../../../ai/src/modules/ai/functions/settings-definitions.function";
import assistant from "../../../../../../academorix/assistant/src/modules/sidekick/functions/settings.function";
import attendance from "../../../../../../academorix/attendance/src/modules/attendance/attendance.settings";
import calendar from "../../../../../../academorix/calendar-sync/src/modules/calendar_sync/functions/settings-definitions.function";
import commerce from "../../../../../../pay/commerce/src/modules/settings/functions/settings-definitions.function";
import community from "../../../../../../community/community/src/modules/community/functions/settings-definitions.function";
import showcase from "../../../../../../comms/showcase/src/modules/showcase/functions/settings-definitions";
import config from "../../../../../config/src/modules/flags/functions/settings.function";
import facilities from "../../../../../../venue/facilities/src/modules/bookings/functions/settings-definitions.function";
import files from "../../../../../files/src/modules/files/functions/settings-definitions.function";
import development from "../../../../../../academorix/development/src/modules/development/functions/settings-definitions.function";
import documents from "../../../../../../care/documents/src/modules/documents/functions/settings-definitions.function";
import finance from "../../../../../../pay/finance/src/modules/finance/functions/settings-definitions.function";
import forms from "../../../../../forms/src/modules/forms/functions/settings-definitions.function";
import frontdesk from "../../../../../../desk/front-desk/src/modules/reception/functions/settings-definitions.function";
import identity from "../../../../../../id/identity/src/modules/identity/functions/settings.function";
import marketing from "../../../../../../academorix/marketing/src/modules/campaigns/functions/settings-definitions.function";
import messaging from "../../../../../../academorix/messaging/src/modules/messaging/functions/settings-definitions.function";
import notifications from "../../../../../notifications/src/modules/notifications/functions/settings-definitions.function";
import people from "../../../../../../academorix/people/src/modules/athletes/functions/settings-definitions.function";
import safety from "../../../../../../care/safety/src/modules/safety_admin/functions/settings-definitions.function";
import scheduling from "../../../../../../academorix/scheduling/src/modules/scheduling/functions/settings-definitions.function";
import studio from "../../../../../../studio/studio/src/modules/event_maps/functions/settings-definitions.function";
import support from "../../../../../support/src/modules/support_chat/support_chat.settings";
import tenancy from "../../../../../tenancy/src/modules/tenancy/functions/settings.function";
import verification from "../../../../../verification/src/modules/cases/functions/settings-definitions.function";
import videoAnalysis from "../../../../../../vision/video-analysis/src/modules/skills_challenges/functions/settings-definitions.function";
import workforce from "../../../../../../workforce/workforce/src/modules/workforce/functions/settings-definitions.function";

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
 * table (`packages/academorix/cli/src/config/structure/product-units.json`), each key to one owning service, and a prefix shared by services to an explicit list (ACA-3034).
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
  { product: "id", unit: "services/id/identity", file: identity },
  { product: "platform", unit: "services/platform/tenancy", file: tenancy },
  { product: "platform", unit: "services/platform/config", file: config },
  { product: "platform", unit: "services/platform/support", file: support },
  { product: "academorix", unit: "services/academorix/marketing", file: marketing },
  { product: "pay", unit: "services/pay/commerce", file: commerce },
  { product: "academorix", unit: "services/academorix/people", file: people },
  { product: "academorix", unit: "services/academorix/messaging", file: messaging },
  { product: "community", unit: "services/community/community", file: community },
  { product: "desk", unit: "services/desk/front-desk", file: frontdesk },
  { product: "academorix", unit: "services/academorix/scheduling", file: scheduling },
  { product: "academorix", unit: "services/academorix/attendance", file: attendance },
  { product: "showcase", unit: "services/comms/showcase", file: showcase },
  { product: "platform", unit: "services/platform/notifications", file: notifications },
  { product: "venue", unit: "services/venue/facilities", file: facilities },
  { product: "studio", unit: "services/studio/studio", file: studio },
  { product: "academorix", unit: "services/academorix/development", file: development },
  { product: "platform", unit: "services/platform/ai", file: ai },
  // Sidekick preferences, AI permissions and auto stories' stories.autoPublishScoreCards.
  { product: "academorix", unit: "services/academorix/assistant", file: assistant },
  { product: "pay", unit: "services/pay/finance", file: finance },
  { product: "care", unit: "services/care/safety", file: safety },
  // Document expiry reminder days (ACA-1867).
  { product: "care", unit: "services/care/documents", file: documents },
  { product: "academorix", unit: "services/academorix/calendar-sync", file: calendar },
  { product: "vision", unit: "services/vision/video-analysis", file: videoAnalysis },
  // sites.forms.botCheck (ACA-1059).
  { product: "platform", unit: "services/platform/forms", file: forms },
  // Placed in the placement table now (units."services/workforce/workforce").
  { product: "workforce", unit: "services/workforce/workforce", file: workforce },
  // KYC / KYB policy (ACA-704, ID-D18).
  { product: "platform", unit: "services/platform/verification", file: verification },
  // C-12's object_cleanup stuck threshold (platform only).
  { product: "platform", unit: "services/platform/files", file: files },
];

/** Every Definitions File, in registration order (the Registry and the codegen read this). */
export const DEFINITION_FILES: readonly DefinitionsFile[] = PRODUCT_DEFINITIONS.map(
  (entry) => entry.file,
);
