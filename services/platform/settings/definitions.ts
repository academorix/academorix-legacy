import type { DefinitionsFile } from "@academorix/settings";

import ai from "../ai/settings-definitions";
import assistant from "../../insights/assistant/settings";
import attendance from "../../academy/attendance/settings-definitions";
import calendar from "../../academy/calendar-sync/settings-definitions";
import commerce from "../../money/commerce/settings-definitions";
import community from "../../comms/community/settings-definitions";
import config from "../config/settings";
import facilities from "../../academy/facilities/settings-definitions";
import files from "../files/settings-definitions";
import development from "../../coaching/development/settings-definitions";
import finance from "../../money/finance/settings-definitions";
import forms from "../forms/settings-definitions";
import frontdesk from "../../academy/front-desk/settings-definitions";
import identity from "../identity/settings";
import marketing from "../../comms/marketing/settings-definitions";
import messaging from "../../comms/messaging/settings-definitions";
import notifications from "../notifications/settings-definitions";
import people from "../../academy/people/settings-definitions";
import safety from "../../care/safety/settings-definitions";
import scheduling from "../../academy/scheduling/settings-definitions";
import studio from "../../coaching/studio/settings-definitions";
import support from "../support/settings";
import tenancy from "../tenancy/settings";
import verification from "../verification/settings-definitions";
import videoAnalysis from "../../coaching/video-analysis/settings-definitions";
import workforce from "../../academy/workforce/settings-definitions";

/*
 * Every module's Definitions File (spec 049). Data and pure validators only — no Encore
 * primitive — so this list is imported both by the Settings Service (`registry.ts`) and by
 * the build-time codegen (`scripts/settings-gen.mjs`) without crossing a service boundary.
 *
 * Adding a module: write `services/<svc>/settings.ts` with `defineSettings`, add it here, run
 * `pnpm settings:gen`, add the EN / AR labels.
 */
export const DEFINITION_FILES: readonly DefinitionsFile[] = [
  identity,
  tenancy,
  config,
  support,
  marketing,
  commerce,
  people,
  messaging,
  community,
  frontdesk,
  scheduling,
  attendance,
  notifications,
  facilities,
  studio,
  development,
  ai,
  // Sidekick preferences, AI permissions and auto stories' stories.autoPublishScoreCards.
  assistant,
  finance,
  safety,
  calendar,
  videoAnalysis,
  // sites.forms.botCheck (ACA-1059).
  forms,
  workforce,
  // KYC / KYB policy (ACA-704, ID-D18).
  verification,
  // C-12's object_cleanup stuck threshold (platform only).
  files,
];
