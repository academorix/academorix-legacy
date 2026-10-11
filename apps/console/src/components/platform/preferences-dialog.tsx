import { useFlag } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { Palette } from "@gravity-ui/icons";
import { Button, Description, Label, Modal, Switch } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { AppearanceDialog } from "@/components/appearance/appearance-editor";
import { ViewSegment } from "@/components/dashboard/layout";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { SupportConfirmDialog } from "@/components/help/confirm-dialog";
import { SHOW_QA_LOCALES, useDigitsPreference, useI18n } from "@/lib/i18n";
import { useConsoleTours } from "@/walkthroughs/use-console-tours";

import { notify } from "./notify";

import {
  usePreferences,
  type DateFormat,
  type Density,
  type SidebarMode,
  type TimeFormat,
} from "./preferences";

/*
 * The one Preferences surface (spec 051 D4, plan §5): appearance, density, sidebar, language,
 * digits, date, time and time zone. Opened from the account menu and ⌘K. Choices apply at
 * once; there is nothing to save.
 */

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <Label>{label}</Label>
        {hint ? <Description>{hint}</Description> : null}
      </div>
      <div className="shrink-0">{children}</div>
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

export function PreferencesDialog({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const { prefs, setPreference } = usePreferences();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const toursOn = useFlag("walkthroughs");
  const tours = useConsoleTours();
  const track = useTrack();
  const [resetOpen, setResetOpen] = useState(false);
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
      <SupportConfirmDialog
        confirmLabel={t("tours.reset.confirm")}
        isOpen={resetOpen}
        title={t("tours.reset.title")}
        tone="accent"
        body={t("tours.reset.body")}
        onConfirm={async () => {
          await tours.resetAll();
          track("tours_reset", { surface: "console", scope: "all" });
          notify.success(t("tours.reset.done"));
        }}
        onOpenChange={setResetOpen}
      />
      <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <Modal.Container size="md">
          <Modal.Dialog data-testid="preferences-dialog">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{t("console.prefs.title")}</Modal.Heading>
              <Description>{t("console.prefs.description")}</Description>
            </Modal.Header>
            <Modal.Body className="divide-y divide-separator">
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
              <Row
                hint={t("setting.locale.timezone.description")}
                label={t("setting.locale.timezone")}
              >
                <EnumCombobox
                  className="w-full sm:w-64"
                  hideLabel
                  label={t("setting.locale.timezone")}
                  options={zoneOptions}
                  value={prefs.timezone}
                  onChange={(id) => setPreference("timezone", id ?? "academy")}
                />
              </Row>
              {toursOn ? (
                <>
                  <Row hint={t("tours.prefs.autoplay.hint")} label={t("tours.prefs.autoplay")}>
                    <Switch
                      aria-label={t("tours.prefs.autoplay")}
                      isSelected={tours.autoplay}
                      onChange={(on) =>
                        void tours.setAutoplay(on).then(
                          () =>
                            track("tours_autoplay_changed", { surface: "console", enabled: on }),
                          (e: unknown) => notify.apiError(e),
                        )
                      }
                    >
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch>
                  </Row>
                  <Row hint={t("tours.prefs.replay.hint")} label={t("tours.prefs.title")}>
                    <Button size="sm" variant="secondary" onPress={() => setResetOpen(true)}>
                      {t("tours.prefs.replay")}
                    </Button>
                  </Row>
                </>
              ) : null}
            </Modal.Body>
            <Modal.Footer>
              <Button slot="close" variant="primary">
                {t("console.prefs.done")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
