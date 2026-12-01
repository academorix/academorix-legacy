import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import type { Answers } from "@academorix/api";
import {
  useMySecurity,
  useSaveMyProfile,
  useTenantContext,
  type UseJourney,
} from "@academorix/api/react";
import {
  avatarRoleFor,
  CONSOLE_PERSONAL_SCREENS,
  CONSOLE_UNASKED_PERSONAL_STEPS,
  fullName,
  isColourPresetId,
  NOT_ASKED_ON_CONSOLE,
  screenState,
  type ConsolePersonalScreenKey,
} from "@academorix/domain";
import {
  ChevronDown,
  CircleQuestion,
  Fingerprint,
  Lock,
  Magnifier,
  Persons,
} from "@gravity-ui/icons";
import {
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  InputGroup,
  Label,
  Modal,
  TextField,
} from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useOptionalActiveScope } from "@academorix/tenancy";

import { AvatarPicker } from "@/components/dashboard/avatar-picker";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { OfficialPhotoPanel } from "@/components/dashboard/staff/official-photo-panel";
import { SHORTCUTS, ShortcutKbd } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { ChoiceCards, ModePreview } from "@/components/platform/choice-cards";
import { LanguageMenu } from "@/components/platform/language-menu";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { useTheme, type Theme } from "@/components/theme/theme";

import { Celebration } from "./celebration";
import { AcademyLead, FinishAppsSlot, ReadyList } from "./finish-extras";
import { useSaveAppearanceChoice, useSaveUserSettings } from "./integrations";
import {
  JourneyRunner,
  type FinishContext,
  type StepContext,
  type StepDefinition,
} from "./journey-runner";
import { ProtectedMethods, SecurityCards } from "./security-cards";
import { tourSteps, type TourStep as TourStop } from "./welcome-tour-model";
import { StepShell } from "./wizard-frame";

/*
 * /onboarding/personal — the Personal Journey on the console (spec 045 Req 1, 3, 8), rebuilt to the
 * approved board `OnbStaff` (ACA-2627, owner review 28 Nov 2026): three steps.
 *
 *   Your profile     picture, preferred name, language (the one language switcher) and theme
 *                    (Match device, Light, Dark); the right pane says what comes next
 *   Sign-in safety   enrol a passkey or two-step in place; once protected, one row per method
 *   Your Home        the three top-bar controls, each with a real fragment of the control
 *   All set          one centred column: the one primary, "What's ready", the apps
 *
 * The run keeps its six steps (`PERSONAL_STEPS`): the profile screen answers language and
 * appearance, and notifications and preferences, which live in Account and Settings, are closed as
 * not asked here (`NOT_ASKED_ON_CONSOLE`), so the app's journey and the server are unchanged.
 * Every choice previews live and is written by its owner on "Save and continue"; Skip and Finish
 * later are always there.
 */

const SCREEN_NAME: Record<ConsolePersonalScreenKey, string> = {
  profile: "console.onb.screen.profile",
  security: "console.onb.screen.security",
  tour: "console.onb.screen.tour",
};

export function PersonalJourneyPage() {
  const { t } = useI18n();
  const render: Record<ConsolePersonalScreenKey, StepDefinition["render"]> = {
    profile: (c) => <ProfileStep ctx={c} />,
    security: (c) => <SecurityStep ctx={c} />,
    tour: (c) => <TourStep ctx={c} />,
  };
  const steps: StepDefinition[] = CONSOLE_PERSONAL_SCREENS.map((s) => ({
    id: s.steps[0],
    covers: s.steps,
    name: t.dynamic(SCREEN_NAME[s.key], s.key),
    render: render[s.key],
  }));
  return (
    <JourneyRunner
      celebrate={(j, finish) => <PersonalCelebration finish={finish} j={j} />}
      docTitle={t("console.onb.personal.docTitle")}
      journey="personal"
      steps={steps}
      unasked={{ steps: CONSOLE_UNASKED_PERSONAL_STEPS, answers: NOT_ASKED_ON_CONSOLE }}
    />
  );
}

const str = (a: Answers | null, k: string): string | null => {
  const v = a?.[k];
  return typeof v === "string" ? v : null;
};
const isTheme = (v: unknown): v is Theme => v === "light" || v === "dark" || v === "system";

/** A numbered heading in the right pane ("2 Next: sign-in safety"). */
function PaneHeading({ n, id, children }: { n: number; id: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-secondary type-caption font-semibold tabular-nums"
      >
        {n}
      </span>
      <h2 className="type-label text-muted" id={id}>
        {children}
      </h2>
    </div>
  );
}

/** "Then: your Home": what the member will find after set-up (true for every role). */
function HomeNext({ n }: { n: number }) {
  const t = useT();
  return (
    <section aria-labelledby="onb-next-home" className="space-y-3">
      <PaneHeading id="onb-next-home" n={n}>
        {t("console.onb.next.home")}
      </PaneHeading>
      <ul className="type-small list-disc space-y-1.5 ps-5 text-muted">
        <li>{t("console.onb.next.homeToday")}</li>
        <li>{t("console.onb.next.homeScope")}</li>
        <li>{t("console.onb.next.homeTools")}</li>
      </ul>
    </section>
  );
}

// --- profile ----------------------------------------------------------------------------------

function ProfileStep({ ctx }: { ctx: StepContext }) {
  const { t, locale, setLocale } = useI18n();
  const { me } = useConsoleSession();
  const academy = useTenantContext().data?.tenant ?? null;
  const { mode, setTheme, modeLocked, appearance } = useTheme();
  const saveSettings = useSaveUserSettings();
  const saveAppearance = useSaveAppearanceChoice();
  const saveProfile = useSaveMyProfile();
  const savedName = me?.user.preferredName ?? "";
  const [preferred, setPreferred] = useState(str(ctx.answers, "preferredName") ?? savedName);
  const [picture, setPicture] = useState<"photo" | "avatar" | null>(null);
  const nameLong = preferred.trim().length > 60;

  const answers = (over: Partial<Record<"locale" | "mode" | "preferredName", string>> = {}) => ({
    locale,
    mode,
    preferredName: preferred,
    ...over,
  });

  // A resumed draft applies at once (the page speaks its language and wears its theme), once.
  const resumed = useRef(false);
  const draftLocale = str(ctx.answers, "locale");
  const draftMode = str(ctx.answers, "mode");
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    if (draftLocale && ACADEMORIX_LOCALES.isLocale(draftLocale) && draftLocale !== locale)
      setLocale(draftLocale);
    if (isTheme(draftMode) && draftMode !== mode && !modeLocked) setTheme(draftMode);
  }, [draftLocale, draftMode, locale, mode, modeLocked, setLocale, setTheme]);

  // The language switcher changes the language at once; the draft follows it.
  const seenLocale = useRef(locale);
  useEffect(() => {
    if (seenLocale.current === locale) return;
    seenLocale.current = locale;
    ctx.setAnswers({ locale, mode, preferredName: preferred });
  }, [ctx, locale, mode, preferred]);

  const firstName = me?.user.preferredName?.trim() || me?.user.firstName || "";
  const role = avatarRoleFor(me?.consoleRole ?? "viewer");

  return (
    <StepShell
      canContinue={!nameLong}
      context={<ProfileNext />}
      contextLabel={t("console.onb.next.label")}
      subtitle={
        academy
          ? t("console.onb.me.subtitle", { academy: academy.name })
          : t("console.onb.me.subtitleNoAcademy")
      }
      title={
        firstName
          ? t("console.onb.me.welcome", { name: firstName })
          : t("console.onb.me.welcomeNoName")
      }
      onContinue={async () => {
        const next = preferred.trim();
        if (next !== savedName) await saveProfile.mutateAsync({ preferredName: next || null });
        // QA pseudo-locales (development only) stay on this browser.
        if (!ACADEMORIX_LOCALES.get(locale).qa)
          await saveSettings({ "appearance.locale": locale }, ctx.writeKey);
        const preset = isColourPresetId(appearance.preset) ? appearance.preset : "academy";
        await saveAppearance({ mode, preset }, ctx.writeKey(`appearance:${mode}`));
        await ctx.complete({ locale, mode, preferredName: next !== "" });
      }}
    >
      {me ? (
        <section
          aria-labelledby="onb-picture"
          className="flex flex-wrap items-center gap-5 rounded-surface border border-separator bg-surface p-5"
        >
          <StaffAvatar
            className="size-24"
            avatar={me.user.avatar}
            name={fullName(me.user)}
            role={role}
            seed={me.user.id}
            userId={me.user.id}
          />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="type-h3" id="onb-picture">
              {t("console.onb.me.picture")}
            </h2>
            <p className="type-small text-muted">{t("console.onb.me.pictureHint")}</p>
            <div className="flex flex-wrap gap-2">
              {academy && role !== "athlete" ? (
                <Button size="sm" variant="secondary" onPress={() => setPicture("photo")}>
                  {t("console.onb.me.uploadPhoto")}
                </Button>
              ) : null}
              {role !== "athlete" ? (
                <Button size="sm" variant="secondary" onPress={() => setPicture("avatar")}>
                  {t("console.onb.me.buildAvatar")}
                </Button>
              ) : null}
            </div>
          </div>
          <Modal.Backdrop
            isOpen={picture !== null}
            onOpenChange={(open) => {
              if (!open) setPicture(null);
            }}
          >
            <Modal.Container size="lg">
              <Modal.Dialog
                aria-label={
                  picture === "photo"
                    ? t("console.onb.me.uploadPhoto")
                    : t("console.onb.me.buildAvatar")
                }
              >
                <Modal.CloseTrigger />
                <Modal.Header>
                  <Modal.Heading>
                    {picture === "photo"
                      ? t("console.onb.me.uploadPhoto")
                      : t("console.onb.me.buildAvatar")}
                  </Modal.Heading>
                </Modal.Header>
                <Modal.Body>
                  {picture === "photo" ? (
                    <OfficialPhotoPanel
                      avatar={me.user.avatar}
                      name={fullName(me.user)}
                      role={role}
                      seed={me.user.id}
                    />
                  ) : (
                    <AvatarPicker />
                  )}
                </Modal.Body>
                <Modal.Footer>
                  <Button variant="secondary" onPress={() => setPicture(null)}>
                    {t("auth.security.done")}
                  </Button>
                </Modal.Footer>
              </Modal.Dialog>
            </Modal.Container>
          </Modal.Backdrop>
        </section>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          fullWidth
          isInvalid={nameLong}
          value={preferred}
          onChange={(v) => {
            setPreferred(v);
            ctx.setAnswers(answers({ preferredName: v }));
          }}
        >
          <Label>{t("console.onb.me.preferredName")}</Label>
          <Input autoComplete="nickname" />
          <Description>{t("console.onb.me.preferredNameHint")}</Description>
          <FieldError>{t("console.onb.me.preferredNameLong")}</FieldError>
        </TextField>
        {me ? (
          <TextField fullWidth isReadOnly value={fullName(me.user)}>
            <Label>{t("console.onb.me.fullName")}</Label>
            <InputGroup fullWidth>
              <InputGroup.Input readOnly className="bidi-name" dir="auto" />
              <InputGroup.Suffix>
                <Lock aria-hidden className="size-3.5 text-muted" />
              </InputGroup.Suffix>
            </InputGroup>
            <Description>{t("console.onb.me.fullNameHint")}</Description>
          </TextField>
        ) : null}
      </div>

      <div className="grid items-start gap-6 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <p className="type-small font-medium">{t("setting.appearance.locale")}</p>
          <LanguageMenu variant="secondary" />
        </div>
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="type-small font-medium">{t("console.onb.me.theme")}</legend>
          <ChoiceCards<Theme>
            ariaLabel={t("console.onb.me.theme")}
            className="max-w-md"
            isDisabled={modeLocked}
            options={(["system", "light", "dark"] as const).map((id) => ({
              id,
              label: t(`theming.mode.${id}`),
              preview: <ModePreview mode={id} />,
            }))}
            value={mode}
            onChange={(v) => {
              setTheme(v);
              ctx.setAnswers(answers({ mode: v }));
            }}
          />
          <p className="type-caption text-muted">
            {modeLocked ? t("theming.mode.locked") : t("console.onb.me.themeHint")}
          </p>
        </fieldset>
      </div>
    </StepShell>
  );
}

/** The profile step's right pane: what the next two steps hold. */
function ProfileNext() {
  const t = useT();
  const required = useMySecurity().data?.requirement === "required";
  return (
    <>
      <section aria-labelledby="onb-next-security" className="space-y-3">
        <PaneHeading id="onb-next-security" n={2}>
          {t("console.onb.next.security")}
        </PaneHeading>
        <div className="flex items-start gap-3 rounded-surface border border-separator bg-background p-4">
          <Fingerprint aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
          <div className="min-w-0 space-y-1">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {t("auth.security.addPasskey")}
              <Chip color={required ? "warning" : "default"} size="sm" variant="soft">
                {required
                  ? t("console.onb.security.required")
                  : t("console.onb.security.recommended")}
              </Chip>
            </p>
            <p className="type-small text-muted">{t("console.onb.next.passkeyBody")}</p>
          </div>
        </div>
        <p className="type-caption text-muted">
          {required ? t("console.onb.next.required") : t("console.onb.next.optional")}
        </p>
      </section>
      <HomeNext n={3} />
    </>
  );
}

// --- security ---------------------------------------------------------------------------------

export function SecurityStep({ ctx }: { ctx: StepContext }) {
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
      context={
        <>
          <section aria-labelledby="onb-why-security" className="space-y-1">
            <h2 className="font-semibold" id="onb-why-security">
              {t("console.onb.security.whyTitle")}
            </h2>
            <p className="type-small text-muted">{t("console.onb.security.why")}</p>
          </section>
          <HomeNext n={3} />
        </>
      }
      contextLabel={t("console.onb.next.label")}
      continueLabel={enrolled ? undefined : t("console.onb.security.later")}
      skippable={false}
      subtitle={
        enrolled
          ? t("console.onb.security.enrolledSubtitle")
          : required
            ? graceEnds
              ? t("console.onb.security.requiredHint", { date: graceEnds })
              : t("console.onb.security.requiredNoDate")
            : t("console.onb.security.subtitle")
      }
      title={t("console.onb.security.title")}
      // "I'll do it later" is a skip, never a completion: the step stays "to finish" until
      // something is enrolled.
      onContinue={() => (enrolled ? ctx.complete({ later: false, required }) : ctx.skip())}
    >
      {enrolled ? (
        <ProtectedMethods totp={totp} />
      ) : (
        <>
          {status && status.requirement !== "none" ? (
            <div className="flex">
              <Chip color={required ? "warning" : "default"} size="sm" variant="soft">
                {required
                  ? t("console.onb.security.required")
                  : t("console.onb.security.recommended")}
              </Chip>
            </div>
          ) : null}
          <SecurityCards passkeys={passkeys} totp={totp} />
          <p className="type-caption text-muted">{t("console.onb.security.reminder")}</p>
        </>
      )}
    </StepShell>
  );
}

// --- tour -------------------------------------------------------------------------------------

/**
 * The welcome tour as the journey's last step: the three top-bar controls, each shown with a real
 * fragment of the control (the scope chip, search with its key caps, help with the Assistant mark),
 * pointed at again by the floating tour (`WelcomeTour`) for a member whose run has no finished tour
 * step. Continue records `shown: true`; Skip is the runner's own skip.
 *
 * ACA-2143: the journey runs under the onboarding gate, where a member invited a moment ago may
 * have no active academy yet. The scope switcher is counted only when the tenancy snapshot has
 * loaded (`useOptionalActiveScope`); with none, the tour leaves its scope stop out instead of
 * throwing "Tenancy hooks must be used inside <TenantProvider>".
 */
export function TourStep({ ctx }: { ctx: StepContext }) {
  const t = useT();
  const { options, scope } = useOptionalActiveScope();
  const steps = tourSteps({ hasScopeSwitcher: options.length >= 2 });
  const scopeLabel = options.find((o) => o.id === (scope?.id ?? null))?.label ?? options[0]?.label;
  return (
    <StepShell
      context={
        <section aria-labelledby="onb-after" className="space-y-1">
          <h2 className="font-semibold" id="onb-after">
            {t("console.onb.next.after")}
          </h2>
          <p className="type-small text-muted">{t("console.onb.next.afterBody")}</p>
        </section>
      }
      contextLabel={t("console.onb.next.label")}
      subtitle={t("console.onb.tour.subtitle")}
      title={t("console.onb.tour.title")}
      onContinue={() => ctx.complete({ shown: true, steps: steps.length })}
    >
      <ul aria-label={t("console.onb.tour.items")} className="flex flex-col gap-3">
        {steps.map((step) => (
          <li
            key={step}
            className="flex flex-col gap-4 rounded-surface border border-separator bg-surface p-4 sm:flex-row sm:items-center"
          >
            <TourFragment scopeLabel={scopeLabel ?? ""} step={step} />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="font-semibold">{t.dynamic(`console.welcome.${step}.title`, "")}</h2>
              <p className="type-small text-muted">
                {t.dynamic(`console.welcome.${step}.body`, "")}
                {step === "search" ? (
                  <>
                    {" "}
                    <ShortcutKbd always decorative={false} shortcut={SHORTCUTS.palette} />
                  </>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </StepShell>
  );
}

/** A still picture of the top-bar control a tour item points at (decorative: the words say it). */
function TourFragment({ step, scopeLabel }: { step: TourStop; scopeLabel: string }) {
  const t = useT();
  const frame =
    "flex h-12 w-full shrink-0 items-center gap-2 rounded-control bg-background px-3 shadow-[inset_0_0_0_1px_var(--separator)] sm:w-56";
  if (step === "scope")
    return (
      <span aria-hidden className={frame}>
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-surface-secondary px-2.5 py-1 type-small font-medium">
          <Persons className="size-3.5 shrink-0" />
          <span className="truncate">{scopeLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted" />
        </span>
      </span>
    );
  if (step === "search")
    return (
      <span aria-hidden className={frame}>
        <span className="flex min-w-0 flex-1 items-center gap-2 rounded-control bg-field-background px-2.5 py-1.5 shadow-[inset_0_0_0_1px_var(--field-border)]">
          <Magnifier className="size-3.5 shrink-0 text-muted" />
          <span className="type-small min-w-0 flex-1 truncate text-muted">
            {t("console.onb.tour.searchHint")}
          </span>
          <ShortcutKbd always shortcut={SHORTCUTS.palette} />
        </span>
      </span>
    );
  return (
    <span aria-hidden className={`${frame} justify-end`}>
      <span className="grid size-8 place-items-center rounded-control bg-surface-secondary">
        <AiMark size={16} />
      </span>
      <span className="grid size-8 place-items-center rounded-control bg-surface-secondary">
        <CircleQuestion className="size-4" />
      </span>
    </span>
  );
}

// --- all set ----------------------------------------------------------------------------------

function PersonalCelebration({ j, finish }: { j: UseJourney; finish: FinishContext }) {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const navigate = useNavigate();
  const run = j.run;
  const security = useMySecurity().data;
  const facts = { securityEnrolled: (security?.passkeys ?? 0) > 0 || security?.totp === true };
  const items = run
    ? CONSOLE_PERSONAL_SCREENS.map((s) => ({
        id: s.steps[0],
        label: t.dynamic(SCREEN_NAME[s.key], s.key),
        state: screenState(run, s.steps, facts),
      }))
    : [];
  return (
    <Celebration
      compact
      burst={{ fresh: finish.fresh, runId: run?.runId ?? null }}
      lead={<AcademyLead />}
      primary={{
        label: t("console.onb.celebrate.toDashboard"),
        onPress: () => void navigate("/", { replace: true }),
      }}
      subtitle={t("console.onb.personal.celebrateSubtitle")}
      title={t("console.onb.personal.celebrateTitle", { name: me?.user.firstName ?? "" })}
    >
      <div className="space-y-6">
        <ReadyList items={items} onFinish={finish.openStep} />
        <FinishAppsSlot />
      </div>
    </Celebration>
  );
}
