import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey as SharedMessageKey } from "@academorix/i18n/definitions";

import type { PhoneModuleKey } from "@/src/functions/module-words.function";

/**
 * Every key the phone's `t()` takes: the shared catalogue's, plus the words phone modules keep in their
 * own locale namespaces (`src/functions/module-words.function.ts`, ACA-3070 / ACA-3280).
 */
export type AcademorixMessageKey = SharedMessageKey | PhoneModuleKey;

/** The translate function as label helpers receive it (`const { t } = useI18n()`). */
export type T = Translate<AcademorixMessageKey>;
