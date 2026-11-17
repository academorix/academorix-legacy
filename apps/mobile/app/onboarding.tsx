import { useTrack } from "@academorix/analytics/native";
import type { Answers } from "@academorix/api";
import {
  useJourney,
  useMySecurity,
  useOnboardingSummary,
  useUpdateNotificationPreferences,
  type UseJourney,
} from "@academorix/api/react";
import {
  applicableSteps,
  COLOUR_PRESETS,
  isColourPresetId,
  isLockedCell,
  nextApplicableStep,
  ONBOARDING_NOTIFICATION_CATEGORIES,
  ONBOARDING_QUIET_HOURS,
  onboardingNotificationDefaults,
  stepWriteKey,
  TOUR_NOT_SHOWN,
  type ColourPresetId,
  type ArrivalStepId,
  type NotificationCategory,
  type StepId,
} from "@academorix/domain";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, ListGroup, Switch } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Fingerprint, KeyRound, Lock } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  ScrollView,
  Text,
  View,
  type ViewInstance,
} from "react-native";
import { SafeAreaView } from "@/components/ui/styled";
import { storedAppearance, type Appearance } from "@/lib/appearance";
import { useAppTheme } from "@/lib/theme-runtime";
import { PushPrimer } from "@/components/notifications/push-primer";
import { ArrivalStep } from "@/components/onboarding/arrival-steps";
import {
  bool,
  leave,
  OptionRow,
  Progress,
  StepShell,
  str,
  Transition,
  type Nav,
  type StepCtx,
} from "@/components/onboarding/journey-frame";
import { PermissionPrimer } from "@/components/onboarding/permission-primer";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { SuccessTick } from "@/components/ui/success-tick";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import { useBiometrics } from "@/lib/biometrics";
import { useDigitsPreference, useI18n } from "@/lib/i18n";
import { AUTH_TABLET_MAX_WIDTH } from "@/lib/layout";
import { deviceJourneyCache, journeyScope } from "@/lib/onboarding";
import { verticalScrollProps } from "@/lib/scroll";
import { useSession } from "@/lib/session";

/*
 * The Personal Journey on the app (spec 045 Req 1–3, 8): language → appearance → notifications
 * (with the push primer: the OS prompt only after "Turn on", 3.1) → preferences → security
 * (passkey and two-step per 044, biometric unlock here) → celebration.
 *
 * Every answer is cached on the device at once and synced to the server (useJourney); Skip and
 * Finish later are on every step; the step title takes accessibility focus on each transition;
 * transitions are 240 ms and off under reduced motion.
 *
 * `?journey=arrival` runs the arrival journey (spec 057 §6.3) in the same frame: the steps the
 * server's summary lists for this member, from `components/onboarding/arrival-steps.tsx`.
 */

type Persona = "coach" | "family" | "athlete" | "staff";

// Spec 044's enrolment screens; the step reads the factor status from `useMySecurity()`.
const SECURITY_ROUTES = {
  passkey: "/security/passkeys",
  twoFactor: "/security/two-factor",
} as const;

// Mode and colour preset go through 043's theme runtime (`useAppTheme().setAppearance`: device
// store + `PATCH /identity/me/appearance`). Language and digits are set on the device here and
// saved to the member's settings (`appearance.locale` / `.digits`) by `PreferencesSync`.

export default function OnboardingScreen() {
  const { journey: param } = useLocalSearchParams<{ journey?: string }>();
  const journey: "personal" | "arrival" = param === "arrival" ? "arrival" : "personal";
  const { me, persona } = useSession();
  const track = useTrack();
  const scope = journeyScope(me?.activeTenantId, me?.user.id);
  const j = useJourney(journey, { surface: "mobile", cache: deviceJourneyCache, scope });
  const summary = useOnboardingSummary(journey === "arrival");
  const [view, setView] = useState<{ step: StepId | "celebrate"; dir: 1 | -1 } | null>(null);
  const who = (persona ?? "staff") as Persona;
  // The journey engine's applicable steps (row 12.14). Arrival: the server's list for this member
  // (the same engine, with their grants and permissions; the rest are pre-skipped on the run).
  const arrivalSteps = summary.data?.arrival?.steps;
  const roles = useMemo(() => (me?.grants ?? []).map((g) => g.role), [me]);
  const steps = useMemo<readonly StepId[]>(
    () =>
      journey === "personal"
        ? applicableSteps("personal", { roles, permissions: [], surface: "mobile" })
        : (arrivalSteps ?? ["profile"]),
    [journey, arrivalSteps, roles],
  );
  const waiting = !j.run || (journey === "arrival" && summary.isLoading);
  // iPad (≥ medium): one centred column instead of a full-width stretch; compact is unchanged.
  const readable = useReadableContentStyle(AUTH_TABLET_MAX_WIDTH);

  useEffect(() => {
    if (view || waiting || !j.run) return;
    const at = j.run.currentStep;
    // A run stopped on the console-only tour has nothing left for the app: close it out.
    if (
      journey === "personal" &&
      j.run.status !== "complete" &&
      nextApplicableStep(j.run, steps) === null
    ) {
      if (!j.run.completed.includes("tour") && !j.run.skipped.includes("tour"))
        void j.complete("tour", TOUR_NOT_SHOWN);
      setView({ step: "celebrate", dir: 1 });
      return;
    }
    setView({
      step:
        j.run.status === "complete"
          ? "celebrate"
          : at && steps.includes(at)
            ? at
            : (nextApplicableStep(j.run, steps) ?? steps[0]!),
      dir: 1,
    });
  }, [j.run, j, view, waiting, steps, journey]);

  useEffect(() => {
    if (!view || view.step === "celebrate") return;
    track("onboarding_step", {
      journey,
      step_id: view.step,
      outcome: "shown",
      surface: "mobile",
      persona: who,
    });
  }, [view, track, who, journey]);

  if (!view || !j.run) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background">
        <ButtonSpinner />
      </SafeAreaView>
    );
  }
  const run = j.run;
  const index = view.step === "celebrate" ? steps.length : steps.indexOf(view.step);

  function advance(from: StepId) {
    const next = nextApplicableStep(
      { completed: [...run.completed, from], skipped: run.skipped },
      steps,
      from,
    );
    if (next) return setView({ step: next, dir: 1 });
    track("onboarding_completed", {
      journey,
      steps_skipped: run.skipped.filter((s) => s !== from && steps.includes(s)).length,
      duration_bucket: "unknown",
    });
    // The console welcome tour is the run's last step and the app has no such screen: record it as
    // not shown so the run completes and the console still offers the tour.
    if (journey === "personal" && !run.completed.includes("tour") && !run.skipped.includes("tour"))
      void j.complete("tour", TOUR_NOT_SHOWN);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setView({ step: "celebrate", dir: 1 });
  }
  const outcome = (s: StepId, o: "completed" | "skipped") =>
    track("onboarding_step", {
      journey,
      step_id: s,
      outcome: o,
      surface: "mobile",
      persona: who,
    });

  const ctx = (id: StepId): StepCtx => ({
    answers: j.answersFor(id),
    setAnswers: (a) => j.setAnswer(id, a),
    complete: async (a) => {
      await j.complete(id, a);
      outcome(id, "completed");
      advance(id);
    },
    writeKey: (record) => stepWriteKey(run.runId ?? `local-${journey}`, id, record),
  });

  const nav: Nav = {
    index,
    total: steps.length,
    offline: j.offline,
    back: index > 0 ? () => setView({ step: steps[index - 1]!, dir: -1 }) : null,
    skip: async () => {
      const s = view.step as StepId;
      await j.skip(s);
      outcome(s, "skipped");
      advance(s);
    },
    finishLater: async () => {
      await j.finishLater();
      leave();
    },
    ...(journey === "arrival" ? { testID: "arrival" } : {}),
  };

  const step = view.step;
  const body =
    step === "celebrate" ? (
      <Celebration j={j} journey={journey} steps={steps} />
    ) : journey === "arrival" ? (
      <ArrivalStep step={step as ArrivalStepId} ctx={ctx(step)} nav={nav} />
    ) : step === "language" ? (
      <LanguageStep ctx={ctx("language")} nav={nav} />
    ) : step === "appearance" ? (
      <AppearanceStep ctx={ctx("appearance")} nav={nav} />
    ) : step === "notifications" ? (
      <NotificationsStep ctx={ctx("notifications")} nav={nav} />
    ) : step === "preferences" ? (
      <PreferencesStep ctx={ctx("preferences")} nav={nav} />
    ) : (
      <SecurityStep ctx={ctx("security")} nav={nav} />
    );

  return (
    <SafeAreaView
      className="flex-1 bg-background"
      edges={["top", "bottom"]}
      testID={journey === "arrival" ? "arrival.screen" : undefined}
    >
      <View className="flex-1" style={readable}>
        {step !== "celebrate" ? <Progress nav={nav} /> : null}
        <Transition key={String(step)} dir={view.dir}>
          {body}
        </Transition>
      </View>
    </SafeAreaView>
  );
}

// --- steps ------------------------------------------------------------------------------------

function LanguageStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: false });
  const [choice, setChoice] = useState<AcademorixLocale>(
    (str(ctx.answers, "locale") as AcademorixLocale | null) ?? locale,
  );
  return (
    <StepShell
      nav={nav}
      title={t("mobile.onb.language.title")}
      subtitle={t("mobile.onb.language.subtitle")}
      onContinue={async () => {
        await ctx.complete({ locale: choice });
        // Switching direction (EN/RU ⇄ AR) may ask to reload the app; the run already moved on.
        if (choice !== locale) setLocale(choice);
      }}
    >
      <ListGroup className="rounded-md">
        {languages.map((l) => (
          <OptionRow
            key={l.code}
            testID={`onboarding.language.${l.code}`}
            title={l.nativeLabel}
            description={l.beta ? t("common.languageBeta") : undefined}
            selected={choice === l.code}
            onPress={() => {
              setChoice(l.code as AcademorixLocale);
              ctx.setAnswers({ locale: l.code });
            }}
          />
        ))}
      </ListGroup>
    </StepShell>
  );
}

function AppearanceStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const { setAppearance } = useAppTheme();
  const [mode, setMode] = useState<Appearance>(
    (str(ctx.answers, "mode") as Appearance | null) ?? storedAppearance(),
  );
  const [preset, setPreset] = useState<ColourPresetId>(() => {
    const p = str(ctx.answers, "preset");
    return isColourPresetId(p) ? p : "academy";
  });
  return (
    <StepShell
      nav={nav}
      title={t("mobile.onb.appearance.title")}
      subtitle={t("mobile.onb.appearance.subtitle")}
      onContinue={async () => {
        setAppearance({ preset });
        await ctx.complete({ mode, preset });
      }}
    >
      <Segment
        value={mode}
        onValueChange={(v: string) => {
          void Haptics.selectionAsync();
          setMode(v as Appearance);
          setAppearance({ mode: v as Appearance });
          ctx.setAnswers({ mode: v, preset });
        }}
      >
        <Segment.Group>
          <Segment.ScrollView>
            <Segment.Indicator />
            {(["system", "light", "dark"] as const).map((v) => (
              <Segment.Item key={v} value={v}>
                <Segment.Label className="font-body-semibold">
                  {t(`mobile.settings.appearance.${v}`)}
                </Segment.Label>
              </Segment.Item>
            ))}
          </Segment.ScrollView>
        </Segment.Group>
      </Segment>
      <View className="gap-2">
        <Text className="px-1 font-body-semibold text-sm text-muted">
          {t("mobile.onb.appearance.preset")}
        </Text>
        <ListGroup className="rounded-md">
          {COLOUR_PRESETS.map((p) => (
            <OptionRow
              key={p.id}
              title={t.dynamic(`common.onb.preset.${p.id}`, p.id)}
              selected={preset === p.id}
              leading={
                <View
                  className={`size-5 rounded-full border border-separator ${p.swatch === null ? "bg-accent" : ""}`}
                  style={p.swatch ? { backgroundColor: p.swatch } : undefined}
                />
              }
              onPress={() => {
                setPreset(p.id);
                ctx.setAnswers({ mode, preset: p.id });
              }}
            />
          ))}
        </ListGroup>
        <Text className="px-1 font-body text-xs text-muted">
          {t("mobile.onb.appearance.presetHint")}
        </Text>
      </View>
    </StepShell>
  );
}

function NotificationsStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const update = useUpdateNotificationPreferences();
  const defaults = useMemo(() => onboardingNotificationDefaults(), []);
  const [pushState, setPushState] = useState<
    "unknown" | "granted" | "denied" | "unavailable" | "undetermined"
  >("unknown");
  const [cats, setCats] = useState<Record<string, boolean>>(() => {
    const raw = str(ctx.answers, "push");
    return raw
      ? (JSON.parse(raw) as Record<string, boolean>)
      : Object.fromEntries(
          ONBOARDING_NOTIFICATION_CATEGORIES.map((c) => [c, Boolean(defaults[c]?.push)]),
        );
  });
  const [quiet, setQuiet] = useState(bool(ctx.answers, "quietEnabled") ?? true);

  const answers = (over: { cats?: Record<string, boolean>; quiet?: boolean } = {}): Answers => ({
    push: JSON.stringify(over.cats ?? cats),
    quietEnabled: over.quiet ?? quiet,
    pushPermission: pushState,
  });

  return (
    <StepShell
      nav={nav}
      title={t("mobile.onb.notifications.title")}
      subtitle={t("mobile.onb.notifications.subtitle")}
      onContinue={async () => {
        const matrix: Partial<Record<NotificationCategory, { push?: boolean; email?: boolean }>> =
          {};
        for (const c of ONBOARDING_NOTIFICATION_CATEGORIES) {
          const cell: { push?: boolean; email?: boolean } = {};
          if (!isLockedCell(c, "push")) cell.push = Boolean(cats[c]);
          if (!isLockedCell(c, "email")) cell.email = Boolean(defaults[c]?.email);
          matrix[c] = cell;
        }
        await update.mutateAsync({
          idempotencyKey: ctx.writeKey("preferences"),
          patch: { matrix, quietHours: { ...ONBOARDING_QUIET_HOURS, enabled: quiet } },
        });
        await ctx.complete(answers());
      }}
    >
      {/* The one primer (components/notifications/push-primer.tsx): the OS prompt only after "Turn on". */}
      <PushPrimer
        variant="inline"
        trigger="onboarding"
        idempotencyKey={ctx.writeKey("push-device")}
        onPermission={setPushState}
      />

      <ListGroup className="rounded-md">
        {ONBOARDING_NOTIFICATION_CATEGORIES.map((c) => {
          const locked = isLockedCell(c, "push");
          const label = t.dynamic(`common.onb.category.${c}`, c);
          return (
            <ListGroup.Item key={c} accessible={false}>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{label}</ListGroup.ItemTitle>
                {locked ? (
                  <ListGroup.ItemDescription className="font-body">
                    {t("mobile.onb.notifications.locked")}
                  </ListGroup.ItemDescription>
                ) : null}
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                {locked ? (
                  <Icon as={Lock} size={16} color="muted" />
                ) : (
                  <Switch
                    isSelected={Boolean(cats[c])}
                    onSelectedChange={(on) => {
                      const next = { ...cats, [c]: on };
                      setCats(next);
                      ctx.setAnswers(answers({ cats: next }));
                    }}
                    accessibilityLabel={label}
                  />
                )}
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
      <ListGroup className="rounded-md">
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.onb.notifications.quiet")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("mobile.onb.notifications.quietHint", {
                start: ONBOARDING_QUIET_HOURS.start,
                end: ONBOARDING_QUIET_HOURS.end,
              })}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              isSelected={quiet}
              onSelectedChange={(on) => {
                setQuiet(on);
                ctx.setAnswers(answers({ quiet: on }));
              }}
              accessibilityLabel={t("mobile.onb.notifications.quiet")}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
    </StepShell>
  );
}

function PreferencesStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  return (
    <StepShell
      nav={nav}
      title={t("mobile.onb.preferences.title")}
      subtitle={t("mobile.onb.preferences.subtitle")}
      onContinue={() => ctx.complete({ digits })}
    >
      <Segment
        value={digits}
        onValueChange={(v: string) => {
          void Haptics.selectionAsync();
          setDigits(v === "arab" ? "arab" : "latn");
          ctx.setAnswers({ digits: v });
        }}
      >
        <Segment.Group>
          <Segment.ScrollView>
            <Segment.Indicator />
            {(["latn", "arab"] as const).map((v) => (
              <Segment.Item key={v} value={v}>
                <Segment.Label className="font-body-semibold">
                  {t(`common.digits.${v}`)}
                </Segment.Label>
              </Segment.Item>
            ))}
          </Segment.ScrollView>
        </Segment.Group>
      </Segment>
      <Text className="px-1 font-body text-sm text-muted">{t("common.digits.hint")}</Text>
    </StepShell>
  );
}

function SecurityStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t, locale } = useI18n();
  const { prefs, kind } = useBiometrics();
  const canUseBiometrics = kind !== null && kind !== "none";
  const status = useMySecurity().data;
  const required = status?.requirement === "required";
  const enrolled = (status?.passkeys ?? 0) > 0 || status?.totp === true;
  const graceEnds = status?.graceEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(status.graceEndsAt))
    : null;
  const cards = [
    {
      id: "passkey" as const,
      icon: Fingerprint,
      to: SECURITY_ROUTES.passkey,
      done: (status?.passkeys ?? 0) > 0,
    },
    {
      id: "twoFactor" as const,
      icon: KeyRound,
      to: SECURITY_ROUTES.twoFactor,
      done: status?.totp === true,
    },
  ];

  return (
    <StepShell
      nav={nav}
      skippable={false}
      title={t("mobile.onb.security.title")}
      subtitle={
        required && graceEnds
          ? t("auth.security.requiredBy", { date: graceEnds })
          : t("mobile.onb.security.subtitle")
      }
      continueLabel={enrolled ? t("mobile.onb.continue") : t("mobile.onb.security.later")}
      onContinue={() =>
        ctx.complete({ later: !enrolled, required, biometric: Boolean(prefs?.unlock) })
      }
    >
      {status && status.requirement !== "none" ? (
        <View className="flex-row">
          <Pill
            label={
              required ? t("mobile.onb.security.required") : t("mobile.onb.security.recommended")
            }
            tone={required ? "warning" : "neutral"}
          />
        </View>
      ) : null}
      <ListGroup className="rounded-md">
        {cards.map((c) => (
          <ListGroup.Item
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${t(`mobile.onb.security.${c.id}`)}. ${t(`mobile.onb.security.${c.id}Benefit`)}`}
            accessibilityState={{ checked: c.done }}
            onPress={() => router.push(c.to as never)}
          >
            <ListGroup.ItemPrefix>
              <Icon as={c.icon} size={22} color="accent" />
            </ListGroup.ItemPrefix>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t(`mobile.onb.security.${c.id}`)}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t(`mobile.onb.security.${c.id}Benefit`)}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            {c.done ? (
              <ListGroup.ItemSuffix>
                <Pill label={t("auth.security.on")} tone="success" />
              </ListGroup.ItemSuffix>
            ) : (
              <ListGroup.ItemSuffix />
            )}
          </ListGroup.Item>
        ))}
      </ListGroup>
      {/* Biometric unlock through the one permission primer (spec 057 V.34): asked after "Turn on". */}
      {canUseBiometrics ? (
        <PermissionPrimer
          kind="biometrics"
          onResult={(r) => ctx.setAnswers({ biometric: r === "granted" })}
        />
      ) : null}
      <Text className="px-1 font-body text-xs text-muted">{t("mobile.onb.security.reminder")}</Text>
    </StepShell>
  );
}

/**
 * The "ready" frame (mobile revamp B3, `MobileArrivalInvite` frame 11): the tone pool, the success
 * tick drawing itself once, the welcome, and how many steps are done (the rest wait on the home
 * checklist). The count is words as well as a number; nothing here is a score.
 */
function Celebration({
  j,
  journey,
  steps,
}: {
  j: UseJourney;
  journey: "personal" | "arrival";
  steps: readonly StepId[];
}) {
  const { t } = useI18n();
  const { me } = useSession();
  const titleRef = useRef<ViewInstance>(null);
  useEffect(() => {
    const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  const later = journey === "personal" && j.run?.answers.security?.later === true;
  const arrival = journey === "arrival";
  const done = (j.run?.completed ?? []).filter((s) => steps.includes(s)).length;
  return (
    <View className="flex-1">
      <ToneGlow testID={arrival ? "arrival.glow" : "onboarding.glow"} height={280} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="items-center gap-6 px-5 pb-6 pt-10"
      >
        <SuccessTick
          size={72}
          label={t("mobile.onb.celebrate.tick")}
          testID={arrival ? "arrival.tick" : "onboarding.tick"}
        />
        <View className="items-center gap-2">
          <View ref={titleRef} accessible accessibilityRole="header">
            <Title className="text-center">
              {t(arrival ? "mobile.arrival.done.title" : "mobile.onb.celebrate.title", {
                name: me?.user.firstName ?? "",
              })}
            </Title>
          </View>
          <Text className="text-center font-body text-base text-muted">
            {t(arrival ? "mobile.arrival.done.body" : "mobile.onb.celebrate.body")}
          </Text>
          {later ? (
            <Text className="text-center font-body text-sm text-warning">
              {t("mobile.onb.celebrate.securityLater")}
            </Text>
          ) : null}
        </View>
        {steps.length > 0 ? (
          <Pill
            label={t("mobile.onb.celebrate.summary", { done, total: steps.length })}
            tone={done === steps.length ? "success" : "neutral"}
          />
        ) : null}
      </ScrollView>
      <View className="px-5 pb-2 pt-3">
        <Button
          size="lg"
          onPress={leave}
          testID={arrival ? "arrival.done" : "onboarding.done"}
          accessibilityLabel={t("mobile.onb.celebrate.done")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.onb.celebrate.done")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
