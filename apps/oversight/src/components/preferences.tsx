import { Globe, Moon, Sun } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";

import { useMode } from "@/lib/brand";
import { OVERSIGHT_LOCALES, useI18n, useOfferedLocales } from "@/lib/i18n";
import { otherMode } from "@/lib/theme";

/* The two per-browser preferences: language (in its own script, never a flag) and light / dark. */

export function LanguageMenu() {
  const { t, locale, setLocale } = useI18n();
  const offered = useOfferedLocales();
  // An authority that works in one language has nothing to switch.
  if (offered.length < 2) return null;
  return (
    <Dropdown>
      <Button isIconOnly aria-label={t("oversight.prefs.language")} size="sm" variant="ghost">
        <Globe aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("oversight.prefs.language")}
          selectedKeys={new Set([locale])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : [...keys][0];
            const found = offered.find((l) => l === next);
            if (found) setLocale(found);
          }}
        >
          {offered.map((l) => {
            const name = OVERSIGHT_LOCALES.get(l).nativeLabel;
            return (
              <Dropdown.Item key={l} id={l} textValue={name}>
                <Dropdown.ItemIndicator />
                <Label lang={l}>{name}</Label>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export function ThemeToggle() {
  const { t } = useI18n();
  const { mode, setMode } = useMode();
  const next = otherMode(mode);
  return (
    <Button
      isIconOnly
      aria-label={t(next === "light" ? "oversight.prefs.toLight" : "oversight.prefs.toDark")}
      size="sm"
      variant="ghost"
      onPress={() => setMode(next)}
    >
      {mode === "dark" ? (
        <Sun aria-hidden className="size-4" />
      ) : (
        <Moon aria-hidden className="size-4" />
      )}
    </Button>
  );
}
