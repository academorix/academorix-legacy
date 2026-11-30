import { Display, Globe, Moon, Sun } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { Segment } from "@heroui-pro/react/segment";
import { useEffect, useState } from "react";

import { OPS_LOCALES, useI18n } from "@/components/i18n/i18n";
import {
  applyThemeChoice,
  currentThemeChoice,
  followDeviceTheme,
  THEME_CHOICES,
  type ThemeChoice,
} from "@/functions/theme.function";

/* The two per-browser preferences Ops has: language and light / dark / system. Both sit in every top bar. */

export function LanguageMenu() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Dropdown>
      <Button isIconOnly aria-label={t("ops.language")} size="sm" variant="ghost">
        <Globe aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="glass is-floating border" placement="bottom end">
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
            <Dropdown.Item key={l} id={l} textValue={ACADEMORIX_LOCALES.get(l).nativeLabel}>
              <Dropdown.ItemIndicator />
              <Label lang={l}>{ACADEMORIX_LOCALES.get(l).nativeLabel}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

const THEME_ICONS = { light: Sun, dark: Moon, system: Display } as const;

/**
 * Light / Dark / System as one Segment (rule L21: one choice out of a few, every option visible).
 * Small, like the language button beside it. From sm up each item shows its word; on a phone the
 * three are icons with the word as their accessible name, so the bar never needs a sideways scroll.
 */
export function ThemeSegment() {
  const { t } = useI18n();
  const [choice, setChoice] = useState<ThemeChoice>(currentThemeChoice);
  // "System" moves with the device while the page is open.
  useEffect(() => followDeviceTheme(), []);
  return (
    <Segment
      aria-label={t("ops.theme.label")}
      selectedKey={choice}
      size="sm"
      onSelectionChange={(key) => {
        const next = THEME_CHOICES.find((c) => c === String(key));
        if (!next || next === choice) return;
        applyThemeChoice(next);
        setChoice(next);
      }}
    >
      {THEME_CHOICES.map((c) => {
        const Icon = THEME_ICONS[c];
        return (
          <Segment.Item key={c} aria-label={t(`ops.theme.${c}`)} id={c}>
            <Icon aria-hidden className="size-4 shrink-0" />
            <span className="max-sm:sr-only">{t(`ops.theme.${c}`)}</span>
          </Segment.Item>
        );
      })}
    </Segment>
  );
}
