import type { DefinitionsFile } from "@academorix/settings";

import calendarSync from "../../academy/calendar-sync/settings-definitions";
import facilities from "../../academy/facilities/settings-definitions";
import frontDesk from "../../academy/front-desk/settings-definitions";
import scheduling from "../../academy/scheduling/settings-definitions";
import safety from "../../care/safety/settings-definitions";
import marketing from "../../comms/marketing/settings-definitions";
import development from "../../coaching/development/settings-definitions";
import commerce from "../../money/commerce/settings-definitions";
import finance from "../../money/finance/settings-definitions";
import config from "../config/settings";
import identity from "../identity/settings";
import notifications from "../notifications/settings-definitions";
import support from "../support/settings";
import tenancy from "../tenancy/settings";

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
  // Spec 049 task 9: the stores each service used to keep for its own academy settings.
  commerce,
  finance,
  frontDesk,
  development,
  facilities,
  scheduling,
  safety,
  calendarSync,
  notifications,
];
