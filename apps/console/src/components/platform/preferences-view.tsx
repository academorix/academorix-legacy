import { useFlag } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import {
  Calendar,
  Clock,
  Compass,
  Globe,
  Hashtag,
  Keyboard,
  LayoutRows,
  LayoutSideContentLeft,
  Palette,
  Stopwatch,
  Sun,
} from "@gravity-ui/icons";
import { Button, Description, Label, Switch } from "@heroui/react";
import {
  lazy,
  Suspense,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { AppearanceDialog } from "@/components/appearance/appearance-editor";
import { ViewSegment } from "@/components/dashboard/layout";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { useCanOpen } from "@/lib/access";
import { SHOW_QA_LOCALES, useDigitsPreference, useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { SupportConfirmDialog } from "@/components/help/confirm-dialog";
import { useConsoleTours } from "@/walkthroughs/use-console-tours";

import { AudienceNote } from "./audience-note";
import { ChoiceCards, DensityPreview, ModePreview, SidebarPreview } from "./choice-cards";
import { notify } from "./notify";
import { PrinterPreferences } from "./printer-preferences";

import {
  AUTO_CLOSE_OPTIONS,
  usePreferences,
  type AutoClose,
  type DateFormat,
  type Density,
  type SidebarMode,
  type TimeFormat,
} from "./preferences";
import { isDesktop } from "@/lib/desktop-env";

// Desktop app only, and only when Preferences is open.
const DesktopShellPreferences = lazy(() =>
  import("./desktop-shell-preferences").then((m) => ({ default: m.DesktopShellPreferences })),
);

/*
 * The Preferences view of the account drawer (spec 051 D4, plan §5; UX backlog B1-B3): appearance,
 * density, sidebar, language, digits, date, time and time zone, how long a finished step stays open
 * and whether single-key shortcuts work, each section with its own icon. It also opens from the command palette and the shortcut
 * (they open the account drawer on this view). Choices apply at once; there is nothing to save. Visual choices (mode, density, sidebar)
 * are illustrated choice cards (row 20.34). Language and the light/dark choice live here only.
 */

function Row({
  label,
  hint,
  icon: Icon,
  children,
}: {
  label: string;
  hint?: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon ? (
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted rtl:-scale-x-100" />
        ) : null}
        <div className="flex min-w-0 flex-col">
          <Label>{label}</Label>
          {hint ? <Description>{hint}</Description> : null}
        </div>
      </div>
      <div className="max-w-full">{children}</div>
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

export function PreferencesView({
  onOpenDefaults,
}: {
  /** Leaves the drawer for the academy's defaults (Settings › Appearance). */
  onOpenDefaults?: (to: string) => void;
} = {}) {
  const canOpen = useCanOpen();
  const { t, locale, setLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const { prefs, setPreference } = usePreferences();
  const { setAppearance, modeLocked, output } = useTheme();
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
      <div className="divide-y divide-separator" data-testid="preferences-view">
        <div className="py-3">
          <AudienceNote
            audience="personal"
            link={
              canOpen("/settings/appearance")
                ? {
                    label: t("console.audience.appearance.openDefaults"),
                    ...(onOpenDefaults
                      ? { onPress: () => onOpenDefaults("/settings/appearance") }
                      : { to: "/settings/appearance" }),
                  }
                : undefined
            }
          >
            {t("console.audience.appearance.personalDrawer")}
          </AudienceNote>
        </div>
        <Row
          hint={modeLocked ? t("theming.mode.locked") : undefined}
          icon={Sun}
          label={t("theming.mode.label")}
        >
          <ChoiceCards<"light" | "dark" | "system">
            ariaLabel={t("theming.mode.label")}
            isDisabled={modeLocked}
            options={(["light", "dark", "system"] as const).map((id) => ({
              id,
              label: t(`theming.mode.${id}`),
              preview: <ModePreview mode={id} />,
            }))}
            value={output.mode}
            onChange={(mode) => setAppearance({ mode })}
          />
        </Row>
        <Row icon={Palette} label={t("console.prefs.appearance")}>
          <Button size="sm" variant="secondary" onPress={() => setAppearanceOpen(true)}>
            <Palette aria-hidden className="size-4" />
            {t("console.prefs.appearanceOpen")}
          </Button>
        </Row>
        <Row
          hint={t("setting.appearance.density.description")}
          icon={LayoutRows}
          label={t("setting.appearance.density")}
        >
          <ChoiceCards<Density>
            ariaLabel={t("setting.appearance.density")}
            options={(["comfortable", "compact", "dense"] as const).map((id) => ({
              id,
              label: opt(`setting.option.density.${id}`, id),
              preview: <DensityPreview density={id} />,
            }))}
            value={prefs.density}
            onChange={(v) => setPreference("density", v)}
          />
        </Row>
        <Row
          hint={t("setting.appearance.sidebar.description")}
          // rtl-mirrored: Row flips the icon in RTL
          icon={LayoutSideContentLeft}
          label={t("setting.appearance.sidebar")}
        >
          <ChoiceCards<SidebarMode>
            ariaLabel={t("setting.appearance.sidebar")}
            options={(["auto", "expanded", "collapsed"] as const).map((id) => ({
              id,
              label: opt(`setting.option.sidebar.${id}`, id),
              preview: <SidebarPreview mode={id} />,
            }))}
            value={prefs.sidebar}
            onChange={(v) => setPreference("sidebar", v)}
          />
        </Row>
        <Row icon={Globe} label={t("setting.appearance.locale")}>
          <EnumCombobox
            className="w-full"
            hideLabel
            label={t("setting.appearance.locale")}
            options={languages.map((l) => ({
              id: l.code,
              label: l.beta ? `${l.nativeLabel} · ${t("common.languageBeta")}` : l.nativeLabel,
            }))}
            value={locale}
            onChange={(id) => id && setLocale(id as AcademorixLocale)}
          />
        </Row>
        <Row icon={Hashtag} label={t("setting.appearance.digits")}>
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
        <Row icon={Calendar} label={t("setting.locale.dateFormat")}>
          <EnumCombobox
            className="w-full"
            hideLabel
            label={t("setting.locale.dateFormat")}
            options={(["locale", "dmy", "mdy", "ymd"] as const).map((id) => ({
              id,
              label: opt(`setting.option.dateFormat.${id}`, id),
            }))}
            value={prefs.dateFormat}
            onChange={(v) => setPreference("dateFormat", (v ?? "locale") as DateFormat)}
          />
        </Row>
        <Row icon={Clock} label={t("setting.locale.timeFormat")}>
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
          icon={Compass}
          label={t("setting.locale.timezone")}
        >
          <EnumCombobox
            className="w-full"
            hideLabel
            label={t("setting.locale.timezone")}
            options={zoneOptions}
            value={prefs.timezone}
            onChange={(id) => setPreference("timezone", id ?? "academy")}
          />
        </Row>
        <Row
          hint={t("console.prefs.autoClose.hint")}
          icon={Stopwatch}
          label={t("console.prefs.autoClose")}
        >
          <ViewSegment<AutoClose>
            ariaLabel={t("console.prefs.autoClose")}
            options={AUTO_CLOSE_OPTIONS.map((id) => ({
              id,
              label:
                id === "off"
                  ? t("console.prefs.autoClose.off")
                  : t("console.prefs.autoClose.seconds", { seconds: Number(id) }),
            }))}
            size="sm"
            value={prefs.autoClose}
            onChange={(v) => setPreference("autoClose", v)}
          />
        </Row>
        <Row
          hint={t("console.prefs.singleKey.hint")}
          icon={Keyboard}
          label={t("console.prefs.singleKey")}
        >
          <Switch
            aria-label={t("console.prefs.singleKey")}
            isSelected={prefs.singleKeyShortcuts === "on"}
            onChange={(on) => setPreference("singleKeyShortcuts", on ? "on" : "off")}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        </Row>
        <PrinterPreferences />
        {isDesktop() ? (
          <Suspense fallback={null}>
            <DesktopShellPreferences />
          </Suspense>
        ) : null}
        {toursOn ? (
          <>
            <Row hint={t("tours.prefs.autoplay.hint")} label={t("tours.prefs.autoplay")}>
              <Switch
                aria-label={t("tours.prefs.autoplay")}
                isSelected={tours.autoplay}
                onChange={(on) =>
                  void tours.setAutoplay(on).then(
                    () => track("tours_autoplay_changed", { surface: "console", enabled: on }),
                    (e: unknown) => notify.apiError(e),
                  )
                }
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                </Switch.Content>
              </Switch>
            </Row>
            <Row hint={t("tours.prefs.replay.hint")} label={t("tours.prefs.title")}>
              <Button size="sm" variant="secondary" onPress={() => setResetOpen(true)}>
                {t("tours.prefs.replay")}
              </Button>
            </Row>
          </>
        ) : null}
      </div>
    </>
  );
}
