import { Globe, Moon, Sun } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useState } from "react";

import { OPS_LOCALES, useI18n } from "@/lib/i18n";
import { applyTheme, currentTheme, otherTheme, type Theme } from "@/lib/theme";

/* The two per-browser preferences Ops has: language and light / dark. Both sit in every top bar. */

export function LanguageMenu() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Dropdown>
      <Button isIconOnly aria-label={t("ops.language")} size="sm" variant="ghost">
        <Globe aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("ops.language")}
          selectedKeys={new Set([locale])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : [...keys][0];
            const found = OPS_LOCALES.find((l) => l === next);
            if (found) setLocale(found);
          }}
        >
          {OPS_LOCALES.map((l) => (
            <Dropdown.Item key={l} id={l} textValue={t(`ops.language.${l}`)}>
              <Dropdown.ItemIndicator />
              <Label lang={l}>{t(`ops.language.${l}`)}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export function ThemeToggle() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const next = otherTheme(theme);
  return (
    <Button
      isIconOnly
      aria-label={t(next === "light" ? "ops.theme.toLight" : "ops.theme.toDark")}
      size="sm"
      variant="ghost"
      onPress={() => {
        applyTheme(next);
        setTheme(next);
      }}
    >
      {theme === "dark" ? (
        <Sun aria-hidden className="size-4" />
      ) : (
        <Moon aria-hidden className="size-4" />
      )}
    </Button>
  );
}
