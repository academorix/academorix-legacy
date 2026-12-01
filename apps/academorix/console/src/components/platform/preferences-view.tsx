import type { EffectiveSettingEntry } from "@academorix/api";
import { useEffectiveSettings, useFlag } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { TEXT_SIZES, type AppearancePreference, type TextSize } from "@academorix/theming";
import {
  Calendar,
  Clock,
  Compass,
  Font,
  Globe,
  Hashtag,
  Keyboard,
  Lock,
  LayoutRows,
  LayoutSideContentLeft,
  Palette,
  Picture,
  Stopwatch,
  Sun,
} from "@gravity-ui/icons";
import { Button, Chip, Description, Label } from "@heroui/react";
import {
  lazy,
  Suspense,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { ColourSwatches } from "@/components/appearance/colour-swatches";
import { deviceZone, getAcademyZone, previewDate } from "@/components/dashboard/datetime";
import { ViewSegment } from "@/components/dashboard/layout";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { useCanOpen } from "@/functions/access.function";
import { useDigitsPreference, useI18n } from "@/components/i18n/i18n";
import { numberExample, NUMBER_STYLES } from "@/functions/number-format.function";
import { useTheme } from "@/components/theme/theme";
import { SupportConfirmDialog } from "@/components/help/confirm-dialog";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

import { appearanceChoice, type AppearanceField } from "./appearance-rows";
import { AudienceNote } from "./audience-note";
import {
  ChoiceCards,
  DensityPreview,
  ModePreview,
  NavigationPreview,
  SidebarPreview,
} from "./choice-cards";
import { LanguageMenu } from "./language-menu";
import { notify } from "./notify";
import { PrinterPreferences } from "./printer-preferences";
import { useSettingsPictures } from "./settings-banner/use-settings-pictures";
import { SettingSwitch } from "./setting-switch";
import { saveWithUndo, useUndoablePreference, useUndoCopy } from "./settings-window/undoable-save";

import {
  AUTO_CLOSE_OPTIONS,
  resolveWeekStart,
  usePreferences,
  WEEK_STARTS,
  type AutoClose,
  type DateFormat,
  type Density,
  type NavigationStyle,
  type NumberFormat,
  type RecordsOpenIn,
  type SidebarMode,
  type TimeFormat,
  type WeekStart,
} from "./preferences";
import { isDesktop } from "@/functions/desktop-env.function";

// The Shared Renderer, loaded with the view (a lazy edge: framework-page reaches back to preferences).
const FrameworkCards = lazy(() =>
  import("@/components/dashboard/settings/framework/framework-page").then((m) => ({
    default: m.FrameworkCards,
  })),
);

// Desktop app only, and only when Preferences is open (the web build does not carry it).
const DesktopShellPreferences = __DESKTOP__
  ? lazy(() =>
      import("./desktop-shell-preferences").then((m) => ({ default: m.DesktopShellPreferences })),
    )
  : null;

/*
 * The Preferences view of the account drawer (spec 051 D4, plan §5; UX backlog B1-B3): appearance,
 * density, sidebar, language, digits, date, time and time zone, how long a finished step stays open
 * and whether single-key shortcuts work, each section with its own icon. It also opens from the command palette and the shortcut
 * (they open the account drawer on this view). Choices apply at once; there is nothing to save. Visual choices (mode, density, sidebar)
 * are illustrated choice cards (row 20.34). Language and the light/dark choice live here only.
 * Appearance is one page (ACA-2469): the mode once, then the colours and the text size inline, then
 * density and sidebar (`APPEARANCE_ROWS`); there is no "Edit appearance" dialog.
 */

function Row({
  row,
  label,
  hint,
  icon: Icon,
  badges,
  children,
}: {
  /** The row's id on the page (`data-row`), for the page's order and its tests. */
  row?: string;
  label: string;
  hint?: string;
  /** The academy's default and lock for this key (inherited / overridden / locked). */
  badges?: ReactNode;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 py-3" data-row={row}>
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon ? (
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted rtl:-scale-x-100" />
        ) : null}
        <div className="flex min-w-0 flex-col">
          <Label>{label}</Label>
          {hint ? <Description>{hint}</Description> : null}
        </div>
        {badges}
      </div>
      <div className="max-w-full">{children}</div>
    </div>
  );
}

/** Academy default / override / lock badges for one personal key (same chips as Settings). */
function KeyBadges({ entry }: { entry: EffectiveSettingEntry | undefined }) {
  const { t } = useI18n();
  if (!entry) return null;
  if (entry.locked)
    return (
      <Chip className="ms-auto shrink-0" color="warning" size="sm" variant="soft">
        <Lock aria-hidden className="size-3" />
        <Chip.Label>{t("console.prefs.badge.locked")}</Chip.Label>
      </Chip>
    );
  if (entry.overridden)
    return (
      <Chip className="ms-auto shrink-0" color="accent" size="sm" variant="soft">
        <Chip.Label>{t("settings.fw.badge.overridden")}</Chip.Label>
      </Chip>
    );
  if (entry.source === "tenant" || entry.source === "node")
    return (
      <Chip className="ms-auto shrink-0" size="sm" variant="soft">
        <Chip.Label>
          {t("settings.fw.badge.inherited", { source: t("settings.fw.scope.academy") })}
        </Chip.Label>
      </Chip>
    );
  return null;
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
  const { t, formatLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const userSettings = useEffectiveSettings("user");
  const entryOf = (key: string) => userSettings.data?.entries.find((e) => e.key === key);
  const isLocked = (key: string) => Boolean(entryOf(key)?.locked);
  // The academy's week start (the value the person would inherit), for the "auto" label.
  const academyWeekStart = entryOf("locale.weekStart")?.inherited;
  const { prefs } = usePreferences();
  const pictures = useSettingsPictures();
  const setPreference = useUndoablePreference();
  const { appearance, setAppearance, modeLocked, output, theme } = useTheme();
  const undoCopy = useUndoCopy();
  // Each appearance row's own label, which names its Undo ("Undo change to Text size", ACA-2470).
  const appearanceLabel: Record<AppearanceField, string> = {
    mode: t("theming.mode.label"),
    preset: t("theming.preset.label"),
    textSize: t("theming.textSize.label"),
  };
  // One appearance choice: applied at once (live), saved through ThemeSync's useSaveMyAppearance, Undo in the toast.
  const choose = <F extends AppearanceField>(
    field: F,
    next: AppearancePreference[F],
    current: AppearancePreference[F] = appearance[field],
  ) => {
    const c = appearanceChoice(field, current, next);
    if (c) saveWithUndo(setAppearance, c.previous, c.next, undoCopy(appearanceLabel[field]));
  };
  // Phones always get the full-height sheet, so the choice is not offered there.
  const sidePanelFits = useMediaQuery("(min-width: 900px)");
  const toursOn = useFlag("walkthroughs");
  const tours = useConsoleTours();
  const track = useTrack();
  const [resetOpen, setResetOpen] = useState(false);
  const opt = (key: string, fallback: string) => t.dynamic(key, fallback);
  // Every "follow" option names what it resolves to now, in its own label (P6).
  const follow = (value: string) => t("console.prefs.followLanguageValue", { value });
  const [sample] = useState(() => new Date());
  const sampleIso = sample.toISOString();
  const zoneOptions = useMemo(
    () => [
      {
        id: "academy",
        label: t("console.prefs.timezoneAcademyNow", {
          zone: (getAcademyZone() ?? deviceZone()).replaceAll("_", " "),
        }),
      },
      // "This device's zone" waits for the server: locale.timezone accepts "academy" or an IANA zone
      // again (cf264fbcf), so offering "device" would fail on save. The formatter already resolves it
      // (datetime.ts), so the option comes back as soon as the server accepts the value.
      ...zones().map((z) => ({ id: z, label: z.replaceAll("_", " ") })),
    ],
    [t],
  );

  return (
    <>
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
          row="mode"
        >
          <ChoiceCards<"light" | "dark" | "system">
            ariaLabel={t("theming.mode.label")}
            isDisabled={modeLocked}
            options={(["light", "dark", "system"] as const).map((id) => ({
              id,
              label:
                id === "system"
                  ? t("theming.mode.systemNow", { mode: t(`theming.mode.${theme}`) })
                  : t(`theming.mode.${id}`),
              preview: <ModePreview mode={id} />,
            }))}
            value={output.mode}
            onChange={(v) => choose("mode", v, output.mode)}
          />
        </Row>
        <Row
          hint={t("theming.appearance.description")}
          icon={Palette}
          label={t("theming.preset.label")}
          row="colours"
        >
          <ColourSwatches
            ariaLabel={t("theming.preset.label")}
            value={appearance.preset}
            onChange={(v) => choose("preset", v)}
          />
        </Row>
        <Row icon={Font} label={t("theming.textSize.label")} row="textSize">
          <div className="flex flex-col gap-2">
            <ViewSegment<TextSize>
              ariaLabel={t("theming.textSize.label")}
              options={TEXT_SIZES.map((s) => ({ id: s, label: t(`theming.textSize.${s}`) }))}
              size="sm"
              value={appearance.textSize}
              onChange={(v) => choose("textSize", v)}
            />
            {/* ui.md "picture choices": a setting on a scale keeps its segment and gains one live preview strip. */}
            <p aria-hidden className="rounded-surface border border-separator px-3 py-2 type-body">
              {t("theming.textSize.preview")}
            </p>
          </div>
        </Row>
        <Row
          hint={t("setting.appearance.density.description")}
          icon={LayoutRows}
          label={t("setting.appearance.density")}
          row="density"
        >
          <ChoiceCards<Density>
            ariaLabel={t("setting.appearance.density")}
            options={(["comfortable", "compact", "dense"] as const).map((id) => ({
              id,
              label: opt(`setting.option.density.${id}`, id),
              preview: <DensityPreview density={id} />,
            }))}
            value={prefs.density}
            onChange={(v) => setPreference("density", v, t("setting.appearance.density"))}
          />
        </Row>
        <Row
          hint={t("setting.appearance.sidebar.description")}
          // rtl-mirrored: Row flips the icon in RTL
          icon={LayoutSideContentLeft}
          label={t("setting.appearance.sidebar")}
          row="sidebar"
        >
          <ChoiceCards<SidebarMode>
            ariaLabel={t("setting.appearance.sidebar")}
            options={(["auto", "expanded", "collapsed"] as const).map((id) => ({
              id,
              label: opt(`setting.option.sidebar.${id}`, id),
              preview: <SidebarPreview mode={id} />,
            }))}
            value={prefs.sidebar}
            onChange={(v) => setPreference("sidebar", v, t("setting.appearance.sidebar"))}
          />
        </Row>
        <Row
          hint={t("setting.appearance.navigation.description")}
          // rtl-mirrored: Row flips the icon in RTL
          icon={LayoutSideContentLeft}
          label={t("setting.appearance.navigation")}
        >
          <ChoiceCards<NavigationStyle>
            ariaLabel={t("setting.appearance.navigation")}
            options={(
              [
                ["grouped", "grouped"],
                ["two-level", "twoLevel"],
                ["workspace", "workspace"],
              ] as const
            ).map(([id, key]) => ({
              id,
              label: opt(`setting.option.navigation.${key}`, id),
              preview: <NavigationPreview style={id} />,
            }))}
            value={prefs.navigation}
            onChange={(v) => setPreference("navigation", v, t("setting.appearance.navigation"))}
          />
        </Row>
        {sidePanelFits ? (
          <Row
            hint={t("setting.appearance.recordOpen.description")}
            // rtl-mirrored: Row flips the icon in RTL
            icon={LayoutSideContentLeft}
            label={t("setting.appearance.recordOpen")}
          >
            <ViewSegment<RecordsOpenIn>
              ariaLabel={t("setting.appearance.recordOpen")}
              options={(["panel", "page"] as const).map((id) => ({
                id,
                label: opt(`setting.option.recordOpen.${id}`, id),
              }))}
              size="sm"
              value={prefs.recordsOpenIn}
              onChange={(v) =>
                setPreference("recordsOpenIn", v, t("setting.appearance.recordOpen"))
              }
            />
          </Row>
        ) : null}
        <Row icon={Globe} label={t("setting.appearance.locale")}>
          <LanguageMenu className="w-full justify-between" variant="secondary" withUndo />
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
            onChange={(v) =>
              v === digits
                ? undefined
                : saveWithUndo(setDigits, digits, v, undoCopy(t("setting.appearance.digits")))
            }
          />
        </Row>
        <Row
          badges={<KeyBadges entry={entryOf("locale.numberFormat")} />}
          hint={t("setting.locale.numberFormat.description")}
          icon={Hashtag}
          label={t("setting.locale.numberFormat")}
        >
          <EnumCombobox
            className="w-full"
            hideLabel
            isDisabled={isLocked("locale.numberFormat")}
            label={t("setting.locale.numberFormat")}
            options={NUMBER_STYLES.map((id) => ({
              id,
              label:
                id === "locale"
                  ? follow(numberExample("locale", formatLocale))
                  : numberExample(id, formatLocale),
            }))}
            value={prefs.numberFormat}
            onChange={(v) =>
              setPreference(
                "numberFormat",
                (v ?? "locale") as NumberFormat,
                t("setting.locale.numberFormat"),
              )
            }
          />
        </Row>
        <Row
          badges={<KeyBadges entry={entryOf("locale.dateFormat")} />}
          icon={Calendar}
          label={t("setting.locale.dateFormat")}
        >
          <EnumCombobox
            className="w-full"
            hideLabel
            isDisabled={isLocked("locale.dateFormat")}
            label={t("setting.locale.dateFormat")}
            options={(["locale", "d-mon-y", "dmy", "mdy", "ymd"] as const).map((id) => ({
              id,
              label:
                id === "locale"
                  ? follow(previewDate(sampleIso, "locale", formatLocale))
                  : previewDate(sampleIso, id, formatLocale),
            }))}
            value={prefs.dateFormat}
            onChange={(v) =>
              setPreference(
                "dateFormat",
                (v ?? "locale") as DateFormat,
                t("setting.locale.dateFormat"),
              )
            }
          />
        </Row>
        <Row
          badges={<KeyBadges entry={entryOf("locale.timeFormat")} />}
          icon={Clock}
          label={t("setting.locale.timeFormat")}
        >
          <ViewSegment<TimeFormat>
            ariaLabel={t("setting.locale.timeFormat")}
            options={(["locale", "h12", "h24"] as const).map((id) => ({
              id,
              isDisabled: isLocked("locale.timeFormat"),
              label:
                id === "locale"
                  ? follow(
                      new Intl.DateTimeFormat(formatLocale, {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      }).format(sample),
                    )
                  : opt(`setting.option.timeFormat.${id}`, id),
            }))}
            size="sm"
            value={prefs.timeFormat}
            onChange={(v) => setPreference("timeFormat", v, t("setting.locale.timeFormat"))}
          />
        </Row>
        <Row
          badges={<KeyBadges entry={entryOf("locale.timezone")} />}
          hint={t("setting.locale.timezone.description")}
          icon={Compass}
          label={t("setting.locale.timezone")}
        >
          <EnumCombobox
            className="w-full"
            hideLabel
            isDisabled={isLocked("locale.timezone")}
            label={t("setting.locale.timezone")}
            options={zoneOptions}
            value={prefs.timezone}
            onChange={(id) =>
              setPreference("timezone", id ?? "academy", t("setting.locale.timezone"))
            }
          />
        </Row>
        <Row
          badges={<KeyBadges entry={entryOf("locale.weekStart")} />}
          hint={t("setting.locale.weekStart.description")}
          icon={Calendar}
          label={t("setting.locale.weekStart")}
        >
          <ViewSegment<WeekStart>
            ariaLabel={t("setting.locale.weekStart")}
            options={WEEK_STARTS.map((id) => {
              // "auto" names the academy's day when it has chosen one (P6); its country otherwise.
              const academyDay = resolveWeekStart("auto", academyWeekStart);
              return {
                id,
                isDisabled: isLocked("locale.weekStart"),
                label:
                  id === "auto"
                    ? academyDay
                      ? t("console.prefs.followAcademyValue", {
                          value: opt(`setting.option.weekStart.${academyDay}`, academyDay),
                        })
                      : opt("setting.option.weekStart.auto", id)
                    : opt(`setting.option.weekStart.${id}`, id),
              };
            })}
            size="sm"
            value={prefs.weekStart}
            onChange={(v) => setPreference("weekStart", v, t("setting.locale.weekStart"))}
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
            onChange={(v) => setPreference("autoClose", v, t("console.prefs.autoClose"))}
          />
        </Row>
        <SettingSwitch
          className="py-3"
          description={t("console.prefs.singleKey.hint")}
          icon={Keyboard}
          isSelected={prefs.singleKeyShortcuts === "on"}
          label={t("console.prefs.singleKey")}
          onChange={(on) =>
            setPreference("singleKeyShortcuts", on ? "on" : "off", t("console.prefs.singleKey"))
          }
        />
        <SettingSwitch
          className="py-3"
          description={t("setting.appearance.settingsPictures.description")}
          icon={Picture}
          isDisabled={pictures.locked}
          isSelected={pictures.value === "on"}
          label={t("setting.appearance.settingsPictures")}
          onChange={(on) =>
            on === (pictures.value === "on")
              ? undefined
              : saveWithUndo(
                  pictures.set,
                  !on,
                  on,
                  undoCopy(t("setting.appearance.settingsPictures")),
                )
          }
        />
        <PrinterPreferences />
        {DesktopShellPreferences && isDesktop() ? (
          <Suspense fallback={null}>
            <DesktopShellPreferences />
          </Suspense>
        ) : null}
        {toursOn ? (
          <>
            <SettingSwitch
              className="py-3"
              description={t("tours.prefs.autoplay.hint")}
              isSelected={tours.autoplay}
              label={t("tours.prefs.autoplay")}
              onChange={(on) => {
                if (on === tours.autoplay) return;
                const apply = (value: boolean) =>
                  void tours.setAutoplay(value).then(
                    () => track("tours_autoplay_changed", { surface: "console", enabled: value }),
                    (e: unknown) => notify.apiError(e),
                  );
                saveWithUndo(apply, !on, on, undoCopy(t("tours.prefs.autoplay")));
              }}
            />
            <Row hint={t("tours.prefs.replay.hint")} label={t("tours.prefs.title")}>
              <Button size="sm" variant="secondary" onPress={() => setResetOpen(true)}>
                {t("tours.prefs.replay")}
              </Button>
            </Row>
          </>
        ) : null}
      </div>
      {/* Personal keys the server declares for "Me" with no hand-built row above (calendar busy blocks, default session length): the Shared Renderer draws them. */}
      <div className="mt-4 flex flex-col gap-4">
        <Suspense fallback={null}>
          <FrameworkCards groups={["calendar", "coaching"]} page="general" scope="user" />
        </Suspense>
      </div>
    </>
  );
}
