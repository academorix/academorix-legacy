import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";

/*
 * The one typed translator the shared parts read. It is the same context the app's own provider
 * fills (`I18nProvider` in `@academorix/i18n/react`), so a part draws its words from whichever
 * catalogue the app loaded; no app's `lib/i18n.tsx` is imported here.
 */
export const { useI18n, useT, T } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();
