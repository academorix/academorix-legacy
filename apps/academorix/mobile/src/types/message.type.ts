import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { MobileMessageKey } from "../components/i18n/message-key";

/** The translate function as label helpers receive it (`const { t } = useI18n()`). */
export type T = Translate<MobileMessageKey>;
export type { AcademorixMessageKey, MobileMessageKey };
