import type { ModePreference } from "@academorix/theming";
import { Display, Moon, Sun } from "@gravity-ui/icons";

import { LanguageMenu } from "@/components/platform/language-menu";
import { useI18n } from "@/lib/i18n";
import { APP_VERSION } from "@/lib/config";
import { useTheme } from "@/lib/theme";

import { ViewSegment } from "./layout/view-segment";

/*
 * The account menu's quick settings (launch feedback #33): appearance and language one tap away,
 * on the phone sheet and in the desktop menu, each under its own heading. The full Appearance
 * editor stays in Preferences; an academy that locks the mode shows no theme switch. Language is
 * the same searchable combobox as the header's (no segmented control that stops scaling at four).
 */
export function AccountQuickSettings() {
  const { t } = useI18n();
  const { output, setAppearance, modeLocked } = useTheme();
  return (
    <div className="flex flex-col gap-4">
      {modeLocked ? null : (
        <section aria-labelledby="account-appearance" className="flex flex-col gap-2">
          <h3 className="type-label text-muted" id="account-appearance">
            {t("console.shell.menu.appearance")}
          </h3>
          <ViewSegment<ModePreference>
            fullWidth
            ariaLabel={t("theming.mode.label")}
            options={(["light", "dark", "system"] as const).map((id) => ({
              id,
              label: t(`theming.mode.${id}`),
              icon: id === "light" ? Sun : id === "dark" ? Moon : Display,
            }))}
            size="md"
            value={output.mode}
            onChange={(mode) => setAppearance({ mode })}
          />
        </section>
      )}
      <section aria-labelledby="account-language" className="flex flex-col gap-2">
        <h3 className="type-label text-muted" id="account-language">
          {t("console.shell.language")}
        </h3>
        <LanguageMenu className="w-full" compact={false} />
      </section>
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
