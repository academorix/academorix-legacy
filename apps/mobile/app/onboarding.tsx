import { useTrack } from "@academorix/analytics/native";
import { isApiError, type Answers } from "@academorix/api";
import {
  useJourney,
  useRegisterPushDevice,
  useUpdateNotificationPreferences,
  type UseJourney,
} from "@academorix/api/react";
import {
  COLOUR_PRESETS,
  isColourPresetId,
  isLockedCell,
  ONBOARDING_NOTIFICATION_CATEGORIES,
  ONBOARDING_QUIET_HOURS,
  onboardingNotificationDefaults,
  stepWriteKey,
  type ColourPresetId,
  type NotificationCategory,
  type PersonalStepId,
  type StepId,
} from "@academorix/domain";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, ListGroup, Switch, useToast } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Check, Fingerprint, KeyRound, Lock, ShieldCheck } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, findNodeHandle, Pressable, ScrollView, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  SlideInRight,
  SlideInLeft,
  useReducedMotion,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { storedAppearance, type Appearance } from "@/lib/appearance";
import { useAppTheme } from "@/lib/theme-runtime";
import { Illustration } from "@/components/brand/illustration";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Title } from "@/components/ui/typography";
import { biometricName, setBiometricPref, useBiometrics } from "@/lib/biometrics";
import { useDigitsPreference, useI18n } from "@/lib/i18n";
import { biometricGate } from "@/lib/identity";
import { deviceJourneyCache, journeyScope } from "@/lib/onboarding";
import { push } from "@/lib/push";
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
 */

type Persona = "coach" | "family" | "athlete" | "staff";
const STEPS: readonly PersonalStepId[] = [
  "language",
  "appearance",
  "notifications",
  "preferences",
  "security",
];

// INTEGRATION(044): factor status / requirement and the enrolment screens (passkey, TOTP with
// backup codes). Until 044 lands the cards say "coming soon" and "later" records the reminder.
const SECURITY_ENROLMENT_READY = false;
const SECURITY_ROUTES = {
  passkey: "/security/passkeys",
  twoFactor: "/security/two-factor",
} as const;
const securityStatus = {
  requirement: "recommended" as "recommended" | "required",
  graceEndsAt: null as string | null,
};

// Mode and colour preset go through 043's theme runtime (`useAppTheme().setAppearance`: device
// store + `PATCH /identity/me/appearance`). INTEGRATION(049): user-scope settings keys
// (`appearance.locale`, `appearance.digits`, `appearance.mode`, `appearance.preset`).

const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
const bool = (a: Answers | null, k: string): boolean | null =>
  a && typeof a[k] === "boolean" ? (a[k] as boolean) : null;

export default function OnboardingScreen() {
  const { me, persona } = useSession();
  const track = useTrack();
  const scope = journeyScope(me?.activeTenantId, me?.user.id);
  const j = useJourney("personal", { surface: "mobile", cache: deviceJourneyCache, scope });
  const [view, setView] = useState<{ step: StepId | "celebrate"; dir: 1 | -1 } | null>(null);
  const who = (persona ?? "staff") as Persona;

  useEffect(() => {
    if (view || !j.run) return;
    setView({
      step: j.run.status === "complete" ? "celebrate" : (j.run.currentStep ?? STEPS[0]!),
      dir: 1,
    });
  }, [j.run, view]);

  useEffect(() => {
    if (!view || view.step === "celebrate") return;
    track("onboarding_step", {
      journey: "personal",
      step_id: view.step,
      outcome: "shown",
      surface: "mobile",
      persona: who,
    });
  }, [view, track, who]);

  if (!view || !j.run) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background">
        <ButtonSpinner />
      </SafeAreaView>
    );
  }
  const run = j.run;
  const index =
    view.step === "celebrate" ? STEPS.length : STEPS.indexOf(view.step as PersonalStepId);

  function advance(from: StepId) {
    const done = new Set<StepId>([...run.completed, ...run.skipped, from]);
    const next =
      STEPS.slice(STEPS.indexOf(from as PersonalStepId) + 1).find((s) => !done.has(s)) ??
      STEPS.find((s) => !done.has(s));
    if (next) return setView({ step: next, dir: 1 });
    track("onboarding_completed", {
      journey: "personal",
      steps_skipped: run.skipped.filter((s) => s !== from).length,
      duration_bucket: "unknown",
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setView({ step: "celebrate", dir: 1 });
  }
  const outcome = (s: StepId, o: "completed" | "skipped") =>
    track("onboarding_step", {
      journey: "personal",
      step_id: s,
      outcome: o,
      surface: "mobile",
      persona: who,
    });

  const ctx = (id: PersonalStepId): StepCtx => ({
    answers: j.answersFor(id),
    setAnswers: (a) => j.setAnswer(id, a),
    complete: async (a) => {
      await j.complete(id, a);
      outcome(id, "completed");
      advance(id);
    },
    writeKey: (record) => stepWriteKey(run.runId ?? "local-personal", id, record),
  });

  const nav: Nav = {
    index,
    total: STEPS.length,
    offline: j.offline,
    back: index > 0 ? () => setView({ step: STEPS[index - 1]!, dir: -1 }) : null,
    skip: async () => {
      const s = view.step as PersonalStepId;
      await j.skip(s);
      outcome(s, "skipped");
      advance(s);
    },
    finishLater: async () => {
      await j.finishLater();
      leave();
    },
  };

  const body =
    view.step === "celebrate" ? (
      <Celebration j={j} />
    ) : view.step === "language" ? (
      <LanguageStep ctx={ctx("language")} nav={nav} />
    ) : view.step === "appearance" ? (
      <AppearanceStep ctx={ctx("appearance")} nav={nav} />
    ) : view.step === "notifications" ? (
      <NotificationsStep ctx={ctx("notifications")} nav={nav} />
    ) : view.step === "preferences" ? (
      <PreferencesStep ctx={ctx("preferences")} nav={nav} />
    ) : (
      <SecurityStep ctx={ctx("security")} nav={nav} />
    );

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["top", "bottom"]}>
      {view.step !== "celebrate" ? <Progress nav={nav} /> : null}
      <Transition key={String(view.step)} dir={view.dir}>
        {body}
      </Transition>
    </SafeAreaView>
  );
}

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

// --- frame ------------------------------------------------------------------------------------

interface Nav {
  index: number;
  total: number;
  offline: boolean;
  back: (() => void) | null;
  skip: () => Promise<void>;
  finishLater: () => Promise<void>;
}
interface StepCtx {
  answers: Answers | null;
  setAnswers: (a: Answers) => void;
  complete: (a: Answers) => Promise<void>;
  writeKey: (record: string) => string;
}

function Transition({ dir, children }: { dir: 1 | -1; children: ReactNode }) {
  const reduce = useReducedMotion();
  const entering = reduce ? undefined : (dir === 1 ? SlideInRight : SlideInLeft).duration(240);
  return (
    <Animated.View
      entering={entering ?? FadeIn.duration(0)}
      exiting={reduce ? undefined : FadeOut.duration(120)}
      style={{ flex: 1 }}
    >
      {children}
    </Animated.View>
  );
}

function Progress({ nav }: { nav: Nav }) {
  const { t } = useI18n();
  return (
    <View className="gap-2 px-5 pb-2 pt-3">
      <View className="flex-row items-center justify-between">
        <Text
          className="font-body text-xs text-muted"
          accessibilityLabel={t("mobile.onb.stepOf", { step: nav.index + 1, total: nav.total })}
        >
          {t("mobile.onb.stepOf", { step: nav.index + 1, total: nav.total })}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mobile.onb.finishLater")}
          hitSlop={12}
          onPress={() => void nav.finishLater()}
        >
          <Text className="font-body-semibold text-sm text-accent">
            {t("mobile.onb.finishLater")}
          </Text>
        </Pressable>
      </View>
      <View
        className="flex-row gap-1.5"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: nav.total }, (_, i) => (
          <View
            key={i}
            className={`h-1 flex-1 rounded-full ${i <= nav.index ? "bg-accent" : "bg-surface-secondary"}`}
          />
        ))}
      </View>
      {nav.offline ? (
        <Text className="font-body text-xs text-warning" accessibilityLiveRegion="polite">
          {t("mobile.onb.offline")}
        </Text>
      ) : null}
    </View>
  );
}

/** One step: illustration, a title that takes accessibility focus, the body, the actions. */
function StepShell({
  nav,
  title,
  subtitle,
  children,
  onContinue,
  continueLabel,
  canContinue = true,
  skippable = true,
}: {
  nav: Nav;
  title: string;
  subtitle?: string;
  children?: ReactNode;
  onContinue: () => Promise<void>;
  continueLabel?: string;
  canContinue?: boolean;
  skippable?: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const titleRef = useRef<View>(null);
  const [busy, setBusy] = useState<"continue" | "skip" | null>(null);

  useEffect(() => {
    const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);

  async function run(kind: "continue" | "skip", fn: () => Promise<void>) {
    setBusy(kind);
    try {
      await fn();
      if (kind === "continue") void Haptics.selectionAsync();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: isApiError(e) ? e.message : t("mobile.onb.error") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <View className="flex-1">
      <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-6 pt-4">
        <View className="items-center">
          <Illustration name="empty-week" width={200} />
        </View>
        <View className="gap-2">
          <View ref={titleRef} accessible accessibilityRole="header">
            <Title>{title}</Title>
          </View>
          {subtitle ? <Text className="font-body text-base text-muted">{subtitle}</Text> : null}
        </View>
        {children}
      </ScrollView>
      <View className="gap-2 border-t border-separator px-5 pb-2 pt-3">
        <Button
          size="lg"
          isDisabled={!canContinue || Boolean(busy)}
          onPress={() => void run("continue", onContinue)}
        >
          {busy === "continue" ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {continueLabel ?? t("mobile.onb.continue")}
          </Button.Label>
        </Button>
        <View className="flex-row gap-2">
          {nav.back ? (
            <Button
              className="flex-1"
              variant="ghost"
              isDisabled={Boolean(busy)}
              onPress={nav.back}
            >
              <Button.Label className="font-body-semibold">{t("mobile.onb.back")}</Button.Label>
            </Button>
          ) : null}
          {skippable ? (
            <Button
              className="flex-1"
              variant="ghost"
              isDisabled={Boolean(busy)}
              onPress={() => void run("skip", nav.skip)}
            >
              <Button.Label className="font-body-semibold">{t("mobile.onb.skip")}</Button.Label>
            </Button>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A selectable row (radio semantics) inside a ListGroup. */
function OptionRow({
  title,
  description,
  selected,
  onPress,
  leading,
  disabled,
  suffix,
}: {
  title: string;
  description?: string;
  selected: boolean;
  onPress?: () => void;
  leading?: ReactNode;
  disabled?: boolean;
  suffix?: ReactNode;
}) {
  return (
    <ListGroup.Item
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      accessibilityLabel={description ? `${title}. ${description}` : title}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        void Haptics.selectionAsync();
        onPress?.();
      }}
    >
      {leading ? <ListGroup.ItemPrefix>{leading}</ListGroup.ItemPrefix> : null}
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className={`font-body-semibold ${disabled ? "text-muted" : ""}`}>
          {title}
        </ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        {suffix ?? (selected ? <Icon as={Check} size={20} color="accent" /> : null)}
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}

// --- steps ------------------------------------------------------------------------------------

function LanguageStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: false });
  const [choice, setChoice] = useState<AcademorixLocale>(
    (str(ctx.answers, "locale") as AcademorixLocale | null) ?? locale,
  );
  const [ruInterest, setRuInterest] = useState(bool(ctx.answers, "ruInterest") ?? false);
  return (
    <StepShell
      nav={nav}
      title={t("mobile.onb.language.title")}
      subtitle={t("mobile.onb.language.subtitle")}
      onContinue={async () => {
        await ctx.complete({ locale: choice, ruInterest });
        // Switching direction (EN ⇄ AR) may ask to reload the app; the run already moved on.
        if (choice !== locale) setLocale(choice);
      }}
    >
      <ListGroup className="rounded-md">
        {languages.map((l) => (
          <OptionRow
            key={l.code}
            title={l.nativeLabel}
            selected={choice === l.code}
            onPress={() => {
              setChoice(l.code as AcademorixLocale);
              ctx.setAnswers({ locale: l.code, ruInterest });
            }}
          />
        ))}
        <OptionRow
          title="Русский"
          description={t("mobile.onb.language.ruSoon")}
          selected={false}
          disabled
          suffix={<Pill label={t("mobile.onb.soon")} tone="neutral" />}
        />
      </ListGroup>
      <View className="flex-row items-center justify-between gap-3 px-1">
        <Text className="flex-1 font-body text-sm text-foreground">
          {t("mobile.onb.language.ruNotify")}
        </Text>
        <Switch
          isSelected={ruInterest}
          onSelectedChange={(on) => {
            setRuInterest(on);
            ctx.setAnswers({ locale: choice, ruInterest: on });
          }}
          accessibilityLabel={t("mobile.onb.language.ruNotify")}
        />
      </View>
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
  const register = useRegisterPushDevice();
  const defaults = useMemo(() => onboardingNotificationDefaults(), []);
  const [pushState, setPushState] = useState<
    "unknown" | "granted" | "denied" | "unavailable" | "undetermined"
  >("unknown");
  const [busy, setBusy] = useState(false);
  const [cats, setCats] = useState<Record<string, boolean>>(() => {
    const raw = str(ctx.answers, "push");
    return raw
      ? (JSON.parse(raw) as Record<string, boolean>)
      : Object.fromEntries(
          ONBOARDING_NOTIFICATION_CATEGORIES.map((c) => [c, Boolean(defaults[c]?.push)]),
        );
  });
  const [quiet, setQuiet] = useState(bool(ctx.answers, "quietEnabled") ?? true);

  useEffect(() => {
    void push.getPermission().then(setPushState);
  }, []);

  const answers = (over: { cats?: Record<string, boolean>; quiet?: boolean } = {}): Answers => ({
    push: JSON.stringify(over.cats ?? cats),
    quietEnabled: over.quiet ?? quiet,
    pushPermission: pushState,
  });

  // The primer: value first, the OS prompt only after "Turn on" (3.1).
  async function turnOn() {
    setBusy(true);
    try {
      const permission = await push.requestPermission();
      setPushState(permission);
      if (permission === "granted") {
        const token = await push.getToken();
        if (token)
          await register.mutateAsync({
            platform: push.platform,
            token,
            idempotencyKey: ctx.writeKey("push-device"),
          });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } finally {
      setBusy(false);
    }
  }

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
      {pushState !== "granted" && pushState !== "unavailable" ? (
        <View className="gap-3 rounded-lg bg-accent-soft p-4">
          <Text className="font-body-semibold text-base text-foreground">
            {t("mobile.onb.notifications.primerTitle")}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.onb.notifications.primerBody")}
          </Text>
          {pushState === "denied" ? (
            <Text className="font-body text-sm text-muted">
              {t("mobile.onb.notifications.denied")}
            </Text>
          ) : (
            <Button
              size="md"
              isDisabled={busy}
              onPress={() => void turnOn()}
              accessibilityLabel={t("mobile.onb.notifications.turnOn")}
            >
              {busy ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("mobile.onb.notifications.turnOn")}
              </Button.Label>
            </Button>
          )}
        </View>
      ) : pushState === "granted" ? (
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Check} size={18} color="success" />
          <Text className="font-body text-sm text-foreground">
            {t("mobile.onb.notifications.on")}
          </Text>
        </View>
      ) : null}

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
  const { t } = useI18n();
  const { prefs, kind } = useBiometrics();
  const method = biometricName(kind);
  const canUseBiometrics = kind !== null && kind !== "none";
  const required = securityStatus.requirement === "required";
  const cards = [
    { id: "passkey" as const, icon: Fingerprint, to: SECURITY_ROUTES.passkey },
    { id: "twoFactor" as const, icon: KeyRound, to: SECURITY_ROUTES.twoFactor },
  ];

  async function toggleUnlock(on: boolean) {
    if (on) {
      const r = await biometricGate.authenticate({
        reason: "sensitive",
        prompt: t("mobile.onb.security.biometricPrompt", { method }),
      });
      if (!r.ok) return;
    }
    void Haptics.selectionAsync();
    await setBiometricPref("unlock", on);
    ctx.setAnswers({ biometric: on });
  }

  return (
    <StepShell
      nav={nav}
      skippable={false}
      title={t("mobile.onb.security.title")}
      subtitle={t("mobile.onb.security.subtitle")}
      continueLabel={t("mobile.onb.security.later")}
      onContinue={() => ctx.complete({ later: true, required, biometric: Boolean(prefs?.unlock) })}
    >
      <View className="flex-row">
        <Pill
          label={
            required ? t("mobile.onb.security.required") : t("mobile.onb.security.recommended")
          }
          tone={required ? "warning" : "neutral"}
        />
      </View>
      <ListGroup className="rounded-md">
        {cards.map((c) => (
          <ListGroup.Item
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${t(`mobile.onb.security.${c.id}`)}. ${t(`mobile.onb.security.${c.id}Benefit`)}`}
            disabled={!SECURITY_ENROLMENT_READY}
            onPress={() => SECURITY_ENROLMENT_READY && router.push(c.to as never)}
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
            <ListGroup.ItemSuffix>
              {SECURITY_ENROLMENT_READY ? null : (
                <Pill label={t("mobile.onb.soon")} tone="neutral" />
              )}
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
        ))}
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemPrefix>
            <Icon as={ShieldCheck} size={22} color="accent" />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.onb.security.biometric", { method })}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("mobile.onb.security.biometricBenefit")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              isDisabled={!canUseBiometrics || !prefs}
              isSelected={Boolean(prefs?.unlock)}
              onSelectedChange={(on) => void toggleUnlock(on)}
              accessibilityLabel={t("mobile.onb.security.biometric", { method })}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      <Text className="px-1 font-body text-xs text-muted">{t("mobile.onb.security.reminder")}</Text>
    </StepShell>
  );
}

function Celebration({ j }: { j: UseJourney }) {
  const { t } = useI18n();
  const { me } = useSession();
  const titleRef = useRef<View>(null);
  useEffect(() => {
    const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  const later = j.run?.answers.security?.later === true;
  return (
    <View className="flex-1">
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="items-center gap-6 px-5 pb-6 pt-10"
      >
        <Illustration name="team-pennant" width={260} />
        <View className="items-center gap-2">
          <View ref={titleRef} accessible accessibilityRole="header">
            <Title className="text-center">
              {t("mobile.onb.celebrate.title", { name: me?.user.firstName ?? "" })}
            </Title>
          </View>
          <Text className="text-center font-body text-base text-muted">
            {t("mobile.onb.celebrate.body")}
          </Text>
          {later ? (
            <Text className="text-center font-body text-sm text-warning">
              {t("mobile.onb.celebrate.securityLater")}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      <View className="px-5 pb-2 pt-3">
        <Button size="lg" onPress={leave}>
          <Button.Label className="font-body-semibold">
            {t("mobile.onb.celebrate.done")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
