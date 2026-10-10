import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { Palette } from "@gravity-ui/icons";
import { Button, Description, Label } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { AppearanceDialog } from "@/components/appearance/appearance-editor";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { ViewSegment } from "@/components/dashboard/layout";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { SHOW_QA_LOCALES, useDigitsPreference, useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import {
  usePreferences,
  type DateFormat,
  type Density,
  type SidebarMode,
  type TimeFormat,
} from "./preferences";

/*
 * The one Preferences drawer (a bottom sheet on phones) (spec 051 D4, plan §5): appearance, density, sidebar, language,
 * digits, date, time and time zone. Opened from the account menu and the command palette. Choices apply at
 * once; there is nothing to save.
 */

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="min-w-0">
        <Label>{label}</Label>
        {hint ? <Description>{hint}</Description> : null}
      </div>
      <div className="max-w-full overflow-x-auto">{children}</div>
    </div>
  );
}

const zones = (): string[] => {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf(
      "timeZone",
    );
  } catch {
    return ["UTC"];
  }
};

export function PreferencesDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const { prefs, setPreference } = usePreferences();
  const { setAppearance, modeLocked, output } = useTheme();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const opt = (key: string, fallback: string) => t.dynamic(key, fallback);
  const zoneOptions = useMemo(
    () => [
      { id: "academy", label: t("console.prefs.timezoneAcademy") },
      ...zones().map((z) => ({ id: z, label: z.replaceAll("_", " ") })),
    ],
    [t],
  );
  const languages = ACADEMORIX_LOCALES.list({ includeQa: SHOW_QA_LOCALES });

  return (
    <>
      <AppearanceDialog isOpen={appearanceOpen} onOpenChange={setAppearanceOpen} />
      <OverlaySheet
        ariaLabel={t("console.prefs.title")}
        isOpen={isOpen}
        size="md"
        onOpenChange={onOpenChange}
      >
        <ResourceDrawer
          hideCancel
          bodyClassName="divide-y divide-separator"
          cancelLabel={t("console.prefs.done")}
          primary={{ label: t("console.prefs.done"), onPress: () => onOpenChange(false) }}
          subtitle={t("console.prefs.description")}
          title={t("console.prefs.title")}
        >
          <Row
            hint={modeLocked ? t("theming.mode.locked") : undefined}
            label={t("theming.mode.label")}
          >
            <ViewSegment<"light" | "dark" | "system">
              ariaLabel={t("theming.mode.label")}
              options={(["light", "dark", "system"] as const).map((id) => ({
                id,
                label: t(`theming.mode.${id}`),
                isDisabled: modeLocked,
              }))}
              size="sm"
              value={output.mode}
              onChange={(mode) => setAppearance({ mode })}
            />
          </Row>
          <Row label={t("console.prefs.appearance")}>
            <Button size="sm" variant="secondary" onPress={() => setAppearanceOpen(true)}>
              <Palette aria-hidden className="size-4" />
              {t("console.prefs.appearanceOpen")}
            </Button>
          </Row>
          <Row
            hint={t("setting.appearance.density.description")}
            label={t("setting.appearance.density")}
          >
            <ViewSegment<Density>
              ariaLabel={t("setting.appearance.density")}
              options={(["comfortable", "compact", "dense"] as const).map((id) => ({
                id,
                label: opt(`setting.option.density.${id}`, id),
              }))}
              size="sm"
              value={prefs.density}
              onChange={(v) => setPreference("density", v)}
            />
          </Row>
          <Row
            hint={t("setting.appearance.sidebar.description")}
            label={t("setting.appearance.sidebar")}
          >
            <ViewSegment<SidebarMode>
              ariaLabel={t("setting.appearance.sidebar")}
              options={(["auto", "expanded", "collapsed"] as const).map((id) => ({
                id,
                label: opt(`setting.option.sidebar.${id}`, id),
              }))}
              size="sm"
              value={prefs.sidebar}
              onChange={(v) => setPreference("sidebar", v)}
            />
          </Row>
          <Row label={t("setting.appearance.locale")}>
            <ViewSegment<AcademorixLocale>
              ariaLabel={t("setting.appearance.locale")}
              options={languages.map((l) => ({
                id: l.code as AcademorixLocale,
                label: <span lang={l.pseudo ? undefined : l.code}>{l.nativeLabel}</span>,
                textValue: l.nativeLabel,
              }))}
              size="sm"
              value={locale}
              onChange={(v) => setLocale(v)}
            />
          </Row>
          <Row label={t("setting.appearance.digits")}>
            <ViewSegment<"latn" | "arab">
              ariaLabel={t("setting.appearance.digits")}
              options={[
                { id: "latn", label: t("common.digits.latn") },
                { id: "arab", label: t("common.digits.arab") },
              ]}
              size="sm"
              value={digits}
              onChange={(v) => setDigits(v)}
            />
          </Row>
          <Row label={t("setting.locale.dateFormat")}>
            <ViewSegment<DateFormat>
              ariaLabel={t("setting.locale.dateFormat")}
              options={(["locale", "dmy", "mdy", "ymd"] as const).map((id) => ({
                id,
                label: opt(`setting.option.dateFormat.${id}`, id),
              }))}
              size="sm"
              value={prefs.dateFormat}
              onChange={(v) => setPreference("dateFormat", v)}
            />
          </Row>
          <Row label={t("setting.locale.timeFormat")}>
            <ViewSegment<TimeFormat>
              ariaLabel={t("setting.locale.timeFormat")}
              options={(["locale", "h12", "h24"] as const).map((id) => ({
                id,
                label: opt(`setting.option.timeFormat.${id}`, id),
              }))}
              size="sm"
              value={prefs.timeFormat}
              onChange={(v) => setPreference("timeFormat", v)}
            />
          </Row>
          <Row hint={t("setting.locale.timezone.description")} label={t("setting.locale.timezone")}>
            <EnumCombobox
              className="w-full"
              hideLabel
              label={t("setting.locale.timezone")}
              options={zoneOptions}
              value={prefs.timezone}
              onChange={(id) => setPreference("timezone", id ?? "academy")}
            />
          </Row>
        </ResourceDrawer>
      </OverlaySheet>
    </>
  );
}
