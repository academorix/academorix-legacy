import { settings } from "~encore/clients";

import { platformAuth, platformSettings } from "../../../../../../lib/platform-settings";

/** This service's reader of platform (Ops) settings: `platformInteger(key, default, { min, max })`. */
export const platformInteger = platformSettings(() =>
  settings.effectiveInternal({ scope: "platform" }, { authData: platformAuth() }),
).integer;
