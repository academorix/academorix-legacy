import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import type { ModePreference } from "@academorix/theming";

import { SHOW_QA_LOCALES, useI18n } from "@/lib/i18n";
import { APP_VERSION } from "@/lib/config";
import { useTheme } from "@/lib/theme";

import { ViewSegment } from "./layout/view-segment";

/*
 * The account menu's quick settings (launch feedback #33): theme and language one tap away,
 * on the phone sheet and in the desktop dropdown's header. The full Appearance editor stays in
 * Preferences; an academy that locks the mode shows no theme switch.
 */
export function AccountQuickSettings() {
  const { t, locale, setLocale } = useI18n();
  const { output, setAppearance, modeLocked } = useTheme();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: SHOW_QA_LOCALES });
  return (
    <div className="space-y-2">
      {modeLocked ? null : (
        <ViewSegment<ModePreference>
          fullWidth
          ariaLabel={t("theming.mode.label")}
          options={(["light", "dark", "system"] as const).map((id) => ({
            id,
            label: t(`theming.mode.${id}`),
          }))}
          size="sm"
          value={output.mode}
          onChange={(mode) => setAppearance({ mode })}
        />
      )}
      {languages.length > 1 ? (
        <ViewSegment<string>
          fullWidth
          ariaLabel={t("console.shell.language")}
          options={languages.map((l) => ({
            id: l.code,
            label: <span lang={l.pseudo ? undefined : l.code}>{l.nativeLabel}</span>,
            textValue: l.nativeLabel,
          }))}
          size="sm"
          value={locale}
          onChange={(code) => {
            if (ACADEMORIX_LOCALES.isLocale(code)) setLocale(code as AcademorixLocale);
          }}
        />
      ) : null}
    </div>
  );
}

/** The build the menu footer names (support asks for it). */
export function AccountVersion() {
  const { t } = useI18n();
  return (
    <p className="type-caption px-3 py-2 text-muted">
      {t("console.shell.version", { version: APP_VERSION })}
    </p>
  );
}
