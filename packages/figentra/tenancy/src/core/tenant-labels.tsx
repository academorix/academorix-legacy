import { tenantLabelOverrides } from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nOverrides, useI18n } from "@academorix/i18n/react";
import { useMemo, type ReactNode } from "react";

import { useScopeLevels } from "./context";

/**
 * The tenant's level renames as catalog overrides (`scope.<level>.one|other`: "Campus", "Squad"), for everything
 * below it. Mounted inside the TenantProvider and under the app's `I18nProvider` (ACA-2653 R2, moved from the
 * console's i18n module, so the product apps name their levels the same way).
 */
export function TenantLabels({ children }: { children: ReactNode }) {
  const { levels } = useScopeLevels();
  const { locale } = useI18n();
  const overrides = useMemo(
    () =>
      levels
        ? tenantLabelOverrides(
            levels.all,
            ACADEMORIX_LOCALES.get(ACADEMORIX_LOCALES.resolve(locale)).catalog,
          )
        : {},
    [levels, locale],
  );
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}
