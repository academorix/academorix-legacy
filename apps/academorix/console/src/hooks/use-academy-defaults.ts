import { useLoadedMemberConfig } from "@academorix/api/react";

import { academyDefaults, type AcademyDefaults } from "../functions/academy-defaults.function";

/** The academy's time zone and currency (see `academy-defaults.ts` for the order). */
export const useAcademyDefaults = (): AcademyDefaults => academyDefaults(useLoadedMemberConfig());
