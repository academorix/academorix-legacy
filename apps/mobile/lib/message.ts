import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/** The translate function as label helpers receive it (`const { t } = useI18n()`). */
export type T = Translate<AcademorixMessageKey>;
export type { AcademorixMessageKey };
