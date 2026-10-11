import type { DefinitionsFile } from "@academorix/settings";

import identity from "../identity/settings";
import tenancy from "../tenancy/settings";
import config from "./integration/config-042";

/*
 * Every module's Definitions File (spec 049). Data and pure validators only — no Encore
 * primitive — so this list is imported both by the Settings Service (`registry.ts`) and by
 * the build-time codegen (`scripts/settings-gen.mjs`) without crossing a service boundary.
 *
 * Adding a module: write `services/<svc>/settings.ts` with `defineSettings`, add it here, run
 * `pnpm settings:gen`, add the EN / AR labels.
 */
export const DEFINITION_FILES: readonly DefinitionsFile[] = [identity, tenancy, config];
