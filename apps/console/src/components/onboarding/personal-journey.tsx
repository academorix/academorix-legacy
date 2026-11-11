import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import type { Answers } from "@academorix/api";
import {
  useMySecurity,
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  type UseJourney,
} from "@academorix/api/react";
import {
  COLOUR_PRESETS,
  CATEGORY_INFO,
  isColourPresetId,
  isLockedCell,
  ONBOARDING_NOTIFICATION_CATEGORIES,
  ONBOARDING_NOTIFICATION_CHANNELS,
  ONBOARDING_QUIET_HOURS,
  onboardingNotificationDefaults,
  type ColourPresetId,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Bell, Check, Lock, ShieldCheck } from "@gravity-ui/icons";
import { Time } from "@internationalized/date";
import {
  Alert,
  Chip,
  FieldError,
  Label,
  Radio,
  RadioGroup,
  Switch,
  TimeField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useActiveScope } from "@academorix/tenancy";

import { ChoiceCards, ModePreview } from "@/components/platform/choice-cards";
import { InlineHelp } from "@/components/platform/inline-help";
import { useConsoleSession } from "@/lib/console-session";
import { useDigitsPreference, useI18n, useT } from "@/lib/i18n";
import { useTheme, type Theme } from "@/lib/theme";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { Celebration } from "./celebration";
import { useSaveAppearanceChoice, useSaveUserSettings } from "./integrations";
import { JourneyRunner, type StepContext, type StepDefinition } from "./journey-runner";
import { SecurityCards } from "./security-cards";
import { tourSteps } from "./welcome-tour-model";
import { StepShell } from "./wizard-frame";

/*
 * /onboarding/personal — the Personal Journey on the console (spec 045 Req 1, 3, 8): language →
 * appearance → notifications → preferences → security → celebration. Every choice previews live
 * (language, mode, preset) and is written by its owner on Continue; Skip and Finish later are
 * always there. The console has no push primer: its notification step offers email digests and
 * desktop notifications instead (1.6).
 */

export function PersonalJourneyPage() {
  const { t } = useI18n();
  const steps: StepDefinition[] = [
    {
      id: "language",
      name: t("console.onb.step.language"),
      render: (c) => <LanguageStep ctx={c} />,
    },
    {
      id: "appearance",
      name: t("console.onb.step.appearance"),
      render: (c) => <AppearanceStep ctx={c} />,
    },
    {
      id: "notifications",
      name: t("console.onb.step.notifications"),
      render: (c) => <NotificationsStep ctx={c} />,
    },
    {
      id: "preferences",
      name: t("console.onb.step.preferences"),
      render: (c) => <PreferencesStep ctx={c} />,
    },
    {
      id: "security",
      name: t("console.onb.step.security"),
      render: (c) => <SecurityStep ctx={c} />,
    },
    {
      id: "tour",
      name: t("console.onb.step.tour"),
      render: (c) => <TourStep ctx={c} />,
    },
  ];
  return (
    <JourneyRunner
      celebrate={(j) => <PersonalCelebration j={j} />}
      docTitle={t("console.onb.personal.docTitle")}
      journey="personal"
      steps={steps}
    />
  );
}

const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
const bool = (a: Answers | null, k: string): boolean | null =>
  a && typeof a[k] === "boolean" ? (a[k] as boolean) : null;

// --- tour -------------------------------------------------------------------------------------

/**
 * The welcome tour as the journey's last step: the three header controls, read here and pointed
 * at by the floating tour (`WelcomeTour`) for a member whose run has no finished tour step.
 * Continue records `shown: true`; Skip is the runner's own skip.
 */
function TourStep({ ctx }: { ctx: StepContext }) {
  const t = useT();
  const { options } = useActiveScope();
  const steps = tourSteps({ hasScopeSwitcher: options.length >= 2 });
  return (
    <StepShell
      illustration="onboarding"
      subtitle={t("console.onb.tour.subtitle")}
      title={t("console.onb.tour.title")}
      onContinue={() => ctx.complete({ shown: true, steps: steps.length })}
    >
      <ul aria-label={t("console.onb.tour.items")} className="flex flex-col gap-3">
        {steps.map((step) => (
          <li key={step} className="rounded-2xl bg-surface-secondary p-4">
            <p className="type-title font-medium">
              {t.dynamic(`console.welcome.${step}.title`, "")}
            </p>
            <p className="text-muted">{t.dynamic(`console.welcome.${step}.body`, "")}</p>
          </li>
        ))}
      </ul>
    </StepShell>
  );
}

// --- language ---------------------------------------------------------------------------------

function LanguageStep({ ctx }: { ctx: StepContext }) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: false });
  const chosen = (str(ctx.answers, "locale") as AcademorixLocale | null) ?? locale;
  const saveSettings = useSaveUserSettings();

  // A resumed draft in another language applies at once (the page speaks it).
  useEffect(() => {
    if (chosen !== locale) setLocale(chosen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  function pick(code: AcademorixLocale) {
    setLocale(code);
    ctx.setAnswers({ locale: code });
  }

  return (
    <StepShell
      illustration="language"
      subtitle={t("console.onb.language.subtitle")}
      title={t("console.onb.language.title")}
      onContinue={async () => {
        // QA pseudo-locales (development only) stay on this browser.
        if (!ACADEMORIX_LOCALES.get(locale).qa)
          await saveSettings({ "appearance.locale": locale }, ctx.writeKey);
        await ctx.complete({ locale });
      }}
    >
      <RadioGroup
        aria-label={t("console.onb.language.title")}
        className="grid gap-2 sm:grid-cols-3"
        value={locale}
        onChange={(v) => pick(v as AcademorixLocale)}
      >
        {languages.map((l) => (
          <ChoiceCard
            key={l.code}
            description={l.beta ? t("common.languageBeta") : undefined}
            lang={l.code}
            title={l.nativeLabel}
            value={l.code}
          />
        ))}
      </RadioGroup>
    </StepShell>
  );
}

/** A radio drawn as a card (keyboard: arrows; the selected one carries the accent border + check). */
function ChoiceCard({
  value,
  title,
  description,
  lang,
  leading,
  isDisabled,
}: {
  value: string;
  title: string;
  description?: string;
  lang?: string;
  leading?: React.ReactNode;
  isDisabled?: boolean;
}) {
  return (
    <Radio
      className="group mt-0! w-full rounded-lg border border-separator transition-colors data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft/40"
      isDisabled={isDisabled}
      value={value}
    >
      <Radio.Content className="w-full items-start p-3">
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label className="flex items-center gap-2 font-semibold" lang={lang}>
            {leading}
            {title}
          </Label>
          {description ? <p className="type-small text-muted">{description}</p> : null}
        </span>
      </Radio.Content>
    </Radio>
  );
}

// --- appearance -------------------------------------------------------------------------------

function AppearanceStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const { theme, setTheme, appearance, setAppearance } = useTheme();
  const saveAppearance = useSaveAppearanceChoice();
  const [preset, setPreset] = useState<ColourPresetId>(() => {
    const a = str(ctx.answers, "preset");
    if (isColourPresetId(a)) return a;
    return isColourPresetId(appearance.preset) ? appearance.preset : "academy";
  });
  const mode = (str(ctx.answers, "mode") as Theme | null) ?? theme;

  useEffect(() => {
    if (mode !== theme) setTheme(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- apply a resumed draft once
  }, []);

  const save = (next: { mode?: Theme; preset?: ColourPresetId }) =>
    ctx.setAnswers({ mode: next.mode ?? theme, preset: next.preset ?? preset });

  return (
    <StepShell
      illustration="appearance"
      subtitle={t("console.onb.appearance.subtitle")}
      title={t("console.onb.appearance.title")}
      onContinue={async () => {
        await saveAppearance({ mode: theme, preset }, ctx.writeKey("appearance"));
        await ctx.complete({ mode: theme, preset });
      }}
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("console.onb.appearance.mode")}</legend>
        <ChoiceCards<"light" | "dark">
          ariaLabel={t("console.onb.appearance.mode")}
          className="grid-cols-2"
          options={[
            {
              id: "light",
              label: t("console.onb.appearance.light"),
              description: t("console.onb.appearance.lightHint"),
              preview: <ModePreview mode="light" />,
            },
            {
              id: "dark",
              label: t("console.onb.appearance.dark"),
              description: t("console.onb.appearance.darkHint"),
              preview: <ModePreview mode="dark" />,
            },
          ]}
          value={theme}
          onChange={(v) => {
            setTheme(v);
            save({ mode: v });
          }}
        />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("console.onb.appearance.preset")}</legend>
        <p className="type-small text-muted">{t("console.onb.appearance.presetHint")}</p>
        <RadioGroup
          aria-label={t("console.onb.appearance.preset")}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          value={preset}
          onChange={(v) => {
            if (!isColourPresetId(v)) return;
            setPreset(v);
            // Live preview through the theme runtime; saved on Continue.
            setAppearance({ preset: v });
            save({ preset: v });
          }}
        >
          {COLOUR_PRESETS.map((p) => (
            <ChoiceCard
              key={p.id}
              leading={
                <span
                  aria-hidden
                  className={clsx(
                    "inline-block size-4 shrink-0 rounded-full border border-separator",
                    p.swatch === null && "bg-accent",
                  )}
                  style={p.swatch ? { backgroundColor: p.swatch } : undefined}
                />
              }
              title={t.dynamic(`common.onb.preset.${p.id}`, p.id)}
              value={p.id}
            />
          ))}
        </RadioGroup>
      </fieldset>
    </StepShell>
  );
}

// --- notifications ----------------------------------------------------------------------------

const clock = (v: string) => new Time(Number(v.slice(0, 2)), Number(v.slice(3, 5)));
const hhmm = (v: { hour: number; minute: number }) =>
  `${String(v.hour).padStart(2, "0")}:${String(v.minute).padStart(2, "0")}`;

type Matrix = Partial<Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>>;

function NotificationsStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const defaults = useMemo(() => onboardingNotificationDefaults(), []);
  const saved = ctx.answers;
  const [matrix, setMatrix] = useState<Matrix>(() => {
    const raw = str(saved, "matrix");
    return raw ? (JSON.parse(raw) as Matrix) : defaults;
  });
  const [quiet, setQuiet] = useState({
    enabled: bool(saved, "quietEnabled") ?? ONBOARDING_QUIET_HOURS.enabled,
    start: str(saved, "quietStart") ?? ONBOARDING_QUIET_HOURS.start,
    end: str(saved, "quietEnd") ?? ONBOARDING_QUIET_HOURS.end,
  });
  const [digest, setDigest] = useState(bool(saved, "digest") ?? false);
  const [desktop, setDesktop] = useState(bool(saved, "desktop") ?? false);

  const answers = (
    over: Partial<{ matrix: Matrix; quiet: typeof quiet; digest: boolean; desktop: boolean }>,
  ) => {
    const m = over.matrix ?? matrix;
    const q = over.quiet ?? quiet;
    return {
      matrix: JSON.stringify(m),
      quietEnabled: q.enabled,
      quietStart: q.start,
      quietEnd: q.end,
      digest: over.digest ?? digest,
      desktop: over.desktop ?? desktop,
    };
  };

  function toggle(c: NotificationCategory, ch: NotificationChannel, on: boolean) {
    const m = { ...matrix, [c]: { ...matrix[c], [ch]: on } };
    setMatrix(m);
    ctx.setAnswers(answers({ matrix: m }));
  }

  async function requestDesktop(on: boolean) {
    let granted = on;
    if (on && typeof Notification !== "undefined" && Notification.permission !== "granted")
      granted = (await Notification.requestPermission()) === "granted";
    setDesktop(granted);
    ctx.setAnswers(answers({ desktop: granted }));
  }

  const timeOk = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const quietOk = !quiet.enabled || (timeOk(quiet.start) && timeOk(quiet.end));

  return (
    <StepShell
      illustration="notifications"
      subtitle={t("console.onb.notifications.subtitle")}
      title={t("console.onb.notifications.title")}
      onContinue={async () => {
        // Continue is never silently disabled: the fields show their own error, and so does the step.
        if (!quietOk) throw new Error(t("console.onb.notifications.quiet.invalid"));
        const patchMatrix: Matrix = {};
        for (const c of ONBOARDING_NOTIFICATION_CATEGORIES)
          for (const ch of ONBOARDING_NOTIFICATION_CHANNELS)
            if (!isLockedCell(c, ch))
              patchMatrix[c] = { ...patchMatrix[c], [ch]: Boolean(matrix[c]?.[ch]) };
        const digestCats: NotificationCategory[] = ["announcements", "documents", "messages"];
        await update.mutateAsync({
          idempotencyKey: ctx.writeKey("preferences"),
          patch: {
            matrix: patchMatrix,
            quietHours: quiet,
            ...(digest
              ? {
                  mode: Object.fromEntries(digestCats.map((c) => [c, "digest"])),
                  digestAt: "18:00",
                }
              : {}),
          },
        });
        await ctx.complete(answers({}));
      }}
    >
      <div className="overflow-x-auto rounded-lg border border-separator">
        <table className="w-full min-w-[420px] text-sm">
          <caption className="sr-only">{t("console.onb.notifications.title")}</caption>
          <thead>
            <tr className="border-b border-separator text-muted">
              <th className="px-3 py-2 text-start font-medium" scope="col">
                {t("console.onb.notifications.category")}
              </th>
              {ONBOARDING_NOTIFICATION_CHANNELS.map((ch) => (
                <th key={ch} className="w-24 px-3 py-2 text-center font-medium" scope="col">
                  {t(`console.onb.channel.${ch as "push" | "email"}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ONBOARDING_NOTIFICATION_CATEGORIES.map((c) => (
              <tr key={c} className="border-b border-separator last:border-0">
                <th className="px-3 py-2 text-start font-normal" scope="row">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-medium">{t.dynamic(`common.onb.category.${c}`, c)}</span>
                    {/* Locked rows say why (S13): the lock stays a state mark. */}
                    {ONBOARDING_NOTIFICATION_CHANNELS.some((ch) => isLockedCell(c, ch)) ? (
                      <InlineHelp
                        label={t.dynamic(`common.onb.category.${c}`, c)}
                        testId={`locked-reason-${c}`}
                        whatItIs={t.dynamic(
                          `console.onb.notifications.reason.${c}`,
                          CATEGORY_INFO[c].mandatoryReason ?? "",
                        )}
                      />
                    ) : null}
                  </span>
                </th>
                {ONBOARDING_NOTIFICATION_CHANNELS.map((ch) => {
                  const locked = isLockedCell(c, ch);
                  const label = `${t.dynamic(`common.onb.category.${c}`, c)} · ${t(`console.onb.channel.${ch as "push" | "email"}`)}`;
                  return (
                    <td key={ch} className="px-3 py-2 text-center">
                      <span className="inline-flex items-center gap-1">
                        <Switch
                          aria-label={
                            locked ? `${label} — ${t("console.onb.notifications.locked")}` : label
                          }
                          isDisabled={locked}
                          isSelected={locked || Boolean(matrix[c]?.[ch])}
                          size="sm"
                          onChange={(on) => toggle(c, ch, on)}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                          </Switch.Content>
                        </Switch>
                        {locked ? <Lock aria-hidden className="size-3 text-muted" /> : null}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="type-caption flex items-center gap-1.5 text-muted">
        <Lock aria-hidden className="size-3" />
        {t("console.onb.notifications.lockedHint")}
      </p>

      <div className="space-y-3 rounded-lg border border-separator p-3">
        <Switch
          className="flex-row items-start gap-3"
          isSelected={quiet.enabled}
          onChange={(on) => {
            const q = { ...quiet, enabled: on };
            setQuiet(q);
            ctx.setAnswers(answers({ quiet: q }));
          }}
        >
          <Switch.Content className="items-start">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex flex-col gap-0.5">
              <Label>{t("console.onb.notifications.quiet")}</Label>
            </span>
          </Switch.Content>
        </Switch>
        {quiet.enabled ? (
          <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
            {(["start", "end"] as const).map((k) => (
              <TimeField
                key={k}
                isRequired
                // The 12 or 24 hour cycle follows the language (the console's I18nProvider).
                isInvalid={!timeOk(quiet[k])}
                value={timeOk(quiet[k]) ? clock(quiet[k]) : null}
                validationBehavior="aria"
                onChange={(v) => {
                  const q = { ...quiet, [k]: v ? hhmm(v) : "" };
                  setQuiet(q);
                  ctx.setAnswers(answers({ quiet: q }));
                }}
              >
                <Label>{t(`console.onb.notifications.quiet.${k}`)}</Label>
                <TimeField.Group>
                  <TimeField.Input>
                    {(segment) => <TimeField.Segment segment={segment} />}
                  </TimeField.Input>
                </TimeField.Group>
                <FieldError>{t("console.onb.notifications.quiet.invalid")}</FieldError>
              </TimeField>
            ))}
          </div>
        ) : null}
        <p className="type-caption text-muted">{t("console.onb.notifications.quietHint")}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Switch
          className="flex-row items-start gap-3"
          isSelected={digest}
          onChange={(on) => {
            setDigest(on);
            ctx.setAnswers(answers({ digest: on }));
          }}
        >
          <Switch.Content className="items-start">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex flex-col gap-0.5">
              <Label>{t("console.onb.notifications.digest")}</Label>
              <p className="type-caption text-muted">{t("console.onb.notifications.digestHint")}</p>
            </span>
          </Switch.Content>
        </Switch>
        <Switch
          className="flex-row items-start gap-3"
          isSelected={desktop}
          onChange={(on) => void requestDesktop(on)}
        >
          <Switch.Content className="items-start">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex flex-col gap-0.5">
              <Label className="flex items-center gap-1.5">
                <Bell aria-hidden className="size-3.5" />
                {t("console.onb.notifications.desktop")}
              </Label>
              <p className="type-caption text-muted">
                {t("console.onb.notifications.desktopHint")}
              </p>
            </span>
          </Switch.Content>
        </Switch>
      </div>
      {prefs.isError ? (
        <p className="type-small text-warning" role="status">
          {t("console.onb.notifications.loadError")}
        </p>
      ) : null}
    </StepShell>
  );
}

// --- preferences ------------------------------------------------------------------------------

function PreferencesStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const update = useUpdateNotificationPreferences();
  const academyZone = useAcademyDefaults().timezone;
  const zone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || academyZone,
    [academyZone],
  );
  const saveSettings = useSaveUserSettings();
  const [useDeviceZone, setUseDeviceZone] = useState(bool(ctx.answers, "deviceZone") ?? true);

  return (
    <StepShell
      illustration="preferences"
      subtitle={t("console.onb.preferences.subtitle")}
      title={t("console.onb.preferences.title")}
      onContinue={async () => {
        await saveSettings({ "appearance.digits": digits }, ctx.writeKey);
        if (useDeviceZone)
          await update.mutateAsync({
            idempotencyKey: ctx.writeKey("timezone"),
            patch: { timezone: zone },
          });
        await ctx.complete({ digits, deviceZone: useDeviceZone, timezone: zone });
      }}
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("console.onb.preferences.digits")}</legend>
        <RadioGroup
          aria-label={t("console.onb.preferences.digits")}
          className="grid gap-2 sm:grid-cols-2"
          value={digits}
          onChange={(v) => {
            setDigits(v === "arab" ? "arab" : "latn");
            ctx.setAnswers({ digits: v, deviceZone: useDeviceZone });
          }}
        >
          <ChoiceCard description="0 1 2 3 4" title={t("common.digits.latn")} value="latn" />
          <ChoiceCard description="٠ ١ ٢ ٣ ٤" title={t("common.digits.arab")} value="arab" />
        </RadioGroup>
      </fieldset>
      <Switch
        className="flex-row items-start gap-3"
        isSelected={useDeviceZone}
        onChange={(on) => {
          setUseDeviceZone(on);
          ctx.setAnswers({ digits, deviceZone: on });
        }}
      >
        <Switch.Content className="items-start">
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <span className="flex flex-col gap-0.5">
            <Label>{t("console.onb.preferences.zone", { zone })}</Label>
            <p className="type-caption text-muted">{t("console.onb.preferences.zoneHint")}</p>
          </span>
        </Switch.Content>
      </Switch>
    </StepShell>
  );
}

// --- security ---------------------------------------------------------------------------------

function SecurityStep({ ctx }: { ctx: StepContext }) {
  const { t, locale } = useI18n();
  const status = useMySecurity().data;
  const required = status?.requirement === "required";
  const passkeys = status?.passkeys ?? 0;
  const totp = status?.totp === true;
  const enrolled = passkeys > 0 || totp;
  const graceEnds = status?.graceEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(status.graceEndsAt))
    : null;

  return (
    <StepShell
      // Enrolment happens in place (the cards hold their own forms), so the step has none.
      formless
      continueLabel={enrolled ? t("console.onb.continue") : t("console.onb.security.later")}
      illustration="security"
      skippable={false}
      subtitle={
        enrolled
          ? t("console.onb.security.enrolledSubtitle")
          : required
            ? t("console.onb.security.requiredHint", { date: graceEnds ?? "—" })
            : t("console.onb.security.subtitle")
      }
      title={t("console.onb.security.title")}
      // "I'll do it later" is a skip, never a completion: the step stays "to finish" until
      // something is enrolled.
      onContinue={() => (enrolled ? ctx.complete({ later: false, required }) : ctx.skip())}
    >
      {enrolled ? (
        <Alert status="success">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("console.onb.security.enrolled")}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : status && status.requirement !== "none" ? (
        <div className="flex">
          <Chip color={required ? "warning" : "default"} size="sm" variant="soft">
            <ShieldCheck aria-hidden className="size-3.5" />
            {required ? t("console.onb.security.required") : t("console.onb.security.recommended")}
          </Chip>
        </div>
      ) : null}
      <SecurityCards passkeys={passkeys} totp={totp} />
      <p className="type-caption text-muted">
        {enrolled ? t("console.onb.security.moreLater") : t("console.onb.security.reminder")}
      </p>
    </StepShell>
  );
}

// --- celebration ------------------------------------------------------------------------------

function PersonalCelebration({ j }: { j: UseJourney }) {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const navigate = useNavigate();
  const run = j.run;
  const done = (id: "language" | "appearance" | "notifications" | "preferences" | "security") =>
    run?.completed.includes(id) ?? false;
  const later = run?.answers.security?.later === true || run?.skipped.includes("security");
  const items = [
    { key: "language", ok: done("language") },
    { key: "appearance", ok: done("appearance") },
    { key: "notifications", ok: done("notifications") },
    { key: "preferences", ok: done("preferences") },
  ] as const;
  return (
    <Celebration
      primary={{
        label: t("console.onb.celebrate.toDashboard"),
        onPress: () => void navigate("/", { replace: true }),
      }}
      subtitle={t("console.onb.personal.celebrateSubtitle")}
      title={t("console.onb.personal.celebrateTitle", { name: me?.user.firstName ?? "" })}
    >
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-2">
            {i.ok ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : (
              <span
                aria-hidden
                className="inline-block size-4 rounded-full border border-separator"
              />
            )}
            <span className={clsx(!i.ok && "text-muted")}>
              {t(`console.onb.step.${i.key}`)}
              <span className="sr-only">
                {" "}
                — {i.ok ? t("console.onb.stepDone") : t("console.onb.stepSkipped")}
              </span>
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          {later ? (
            <ShieldCheck aria-hidden className="size-4 text-warning" />
          ) : (
            <Check aria-hidden className="size-4 text-success" />
          )}
          <span>
            {later ? t("console.onb.celebrate.securityLater") : t("console.onb.step.security")}
          </span>
        </li>
      </ul>
    </Celebration>
  );
}
