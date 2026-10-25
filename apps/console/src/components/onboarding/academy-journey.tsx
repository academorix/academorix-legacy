import {
  useConnectOAuthReturn,
  useLinkExistingStripe,
} from "@/components/dashboard/settings/connect-oauth";
import type { Answers, FileRef } from "@academorix/api";
import { assistantLocale, isApiError } from "@academorix/api";
import {
  useLogoUrl,
  useAcademyPlan,
  useAdminSports,
  useApplyOnboardingStructure,
  useAdminStructure,
  useAiSettings,
  useAssistantRun,
  useBackgroundJobs,
  useBusinessEntities,
  useConnectStatus,
  useCreateBusinessEntity,
  useCreateStaffInvite,
  useLoadSampleData,
  useMySecurity,
  useOnboardingSummary,
  useSampleData,
  useSaveSettingsValues,
  useSetSportEnabled,
  useStartConnectOnboarding,
  useTenantTheme,
  type UseJourney,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { JobProgress } from "@/components/dashboard/notifications/running-jobs";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import {
  ACADEMY_PLANS,
  academyPlanMonthlyPrice,
  ATHLETE_BANDS,
  BUSINESS_TYPES,
  defaultSeason,
  formatMoney,
  MOST_POPULAR_PLAN,
  normaliseVatNumber,
  onboardingTax,
  ONBOARDING_PAYMENT_METHODS,
  parseInviteEmails,
  roleAllowedFor,
  SELF_SERVE_PLANS,
  SIGNUP_COUNTRIES,
  SIGNUP_COUNTRY_CURRENCY,
  SIGNUP_SPORTS,
  sport,
  STAFF_BANDS,
  STRUCTURE_DESCRIPTION_MAX,
  STRUCTURE_TEMPLATES,
  templateTeamName,
  templateTeams,
  TRIAL_DAYS,
  vatNumberValid,
  vatRegistrable,
  VAT_STATUSES,
  type AcademyPlanId,
  type BusinessType,
  type OnboardingPaymentMethod,
  type SampleSize,
  type SignupCountry,
  type SportKey,
  type StructureDraft,
  type VatStatus,
} from "@academorix/domain";
import {
  brandPalette,
  EMPTY_TENANT_THEME,
  PALETTE_STEPS,
  RADIUS_STEP_IDS,
  readTenantTheme,
  validateTenantTheme,
  type RadiusStep,
  type TenantThemeInput,
} from "@academorix/theming";
import {
  ArrowRightArrowLeft,
  Check,
  CircleCheckFill,
  CreditCard,
  LogoApple,
  Plus,
  ShieldCheck,
  Sparkles,
  TrashBin,
  Wallet,
} from "@gravity-ui/icons";
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  ColorArea,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  Description,
  FieldError,
  Input,
  Label,
  parseColor,
  ProgressBar,
  Radio,
  RadioGroup,
  Switch,
  Tabs,
  Tag,
  TagGroup,
  TextArea,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type SVGProps,
} from "react";
import { Link, useNavigate } from "react-router";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { PasskeysCard, TwoFactorCard } from "@/routes/me-security";
import { useI18n } from "@/lib/i18n";
import { suggestLogoSlot, type LogoSlot } from "@/lib/logo-slot";
import { isTransientFailure } from "@/lib/network-error";
import { clearMemberCaches } from "@/lib/remote-config";
import { useTheme, type Theme } from "@/lib/theme";
import { THEME_DEFS } from "@/lib/theme-defs";

import { AcademyChip } from "./academy-chip";
import { branchRows, payloadDigest } from "./branch-rows";
import { AppQrCodes, NextSteps, SampleSummary } from "./finish-extras";
import { initiallyOpen } from "./sport-open";
import { SportTeamsRow } from "./sport-teams-row";
import { BRAND_SWATCHES } from "./brand-swatches";
import { Celebration } from "./celebration";
import { useSaveAcademyTheme, useSaveAppearanceChoice, useSaveUserSettings } from "./integrations";
import { GuidePanel } from "./guide-panel";
import { JourneyRunner, type StepContext, type StepDefinition } from "./journey-runner";
import { readPlanIntent } from "./plan-intent";
import { ContextNote, InfoTip, StepShell } from "./wizard-frame";

/*
 * /onboarding/academy — the founder's ONE journey on the console (spec 045 Req 4, 7, 11; owner
 * asks 2026-10-17 §5, rows 20.6–20.12, 20.24): security (passkey / 2FA enrolled inline) → plan
 * (pre-selected from the pricing page's `?plan=`) → profile (with language and appearance) →
 * sports → branding → structure → staff → fees → sample data → the finish page. Each step writes
 * through the owner's API (identity, tenancy settings and theme, sports, branches / season /
 * teams, iam invites, commerce Connect, the business entity) with one idempotency key per record
 * (`ctx.writeKey`), so a retried step replays, never duplicates. Every step can be skipped and
 * the whole thing finished later from the dashboard. Notification preferences moved to the
 * dashboard checklist; the founder's personal run never opens as a second wizard.
 */

/** The branding step's unsaved theme, previewed across the whole journey (row 20.9). */
const BrandDraft = createContext<{
  draft: TenantThemeInput | null;
  setDraft: (d: TenantThemeInput) => void;
}>({ draft: null, setDraft: () => {} });

export function AcademyJourneyPage() {
  const { t } = useI18n();
  const [draft, setDraft] = useState<TenantThemeInput | null>(null);
  const steps: StepDefinition[] = [
    {
      id: "security",
      name: t("console.onb.step.security"),
      render: (c) => <SecurityStep ctx={c} />,
    },
    { id: "plan", name: t("console.onb.step.plan"), render: (c) => <PlanStep ctx={c} /> },
    { id: "profile", name: t("console.onb.step.profile"), render: (c) => <ProfileStep ctx={c} /> },
    { id: "sports", name: t("console.onb.step.sports"), render: (c) => <SportsStep ctx={c} /> },
    {
      id: "branding",
      name: t("console.onb.step.branding"),
      render: (c) => <BrandingStep ctx={c} />,
    },
    {
      id: "structure",
      name: t("console.onb.step.structure"),
      render: (c) => <StructureStep ctx={c} />,
    },
    { id: "staff", name: t("console.onb.step.staff"), render: (c) => <StaffStep ctx={c} /> },
    { id: "fees", name: t("console.onb.step.fees"), render: (c) => <FeesStep ctx={c} /> },
    { id: "sample", name: t("console.onb.step.sample"), render: (c) => <SampleStep ctx={c} /> },
  ];
  return (
    <BrandDraft.Provider value={{ draft, setDraft }}>
      <JourneyRunner
        assist={(stepId, apply) => <GuidePanel key={stepId} stepId={stepId} onApply={apply} />}
        celebrate={(j) => <AcademyFinish j={j} />}
        docTitle={t("console.onb.academy.docTitle")}
        headerChip={<AcademyChip />}
        journey="academy"
        steps={steps}
      />
    </BrandDraft.Provider>
  );
}

const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
const list = (a: Answers | null, k: string): string[] | null =>
  a && Array.isArray(a[k]) ? [...(a[k] as readonly string[])] : null;
// A server failure (5xx / no answer) reads as the step's own translated fallback (CON-034).
const errorText = (e: unknown, fallback: string) =>
  isApiError(e) && !isTransientFailure(e) ? e.message : fallback;

const CURRENCY_COUNTRY = Object.fromEntries(
  Object.entries(SIGNUP_COUNTRY_CURRENCY).map(([c, cur]) => [cur, c]),
) as Record<string, SignupCountry>;

/** Compact radio "chips" for a short, mutually exclusive form choice. */
function ChipRadios<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      className="flex flex-wrap gap-2"
      orientation="horizontal"
      value={value}
      onChange={(v) => onChange(v as T)}
    >
      {options.map((o) => (
        <Radio
          key={o.id}
          className="min-h-9 rounded-full border border-separator px-3.5 py-1.5 text-sm transition-colors data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold"
          value={o.id}
        >
          <Radio.Content>
            <Label className="cursor-pointer">{o.label}</Label>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

/** A radio drawn as a card: the selected one carries the accent border. */
function RadioCard({
  value,
  title,
  description,
  badge,
}: {
  value: string;
  title: string;
  description?: string;
  badge?: string;
}) {
  return (
    <Radio
      className="mt-0! w-full rounded-lg border border-separator data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft/40"
      value={value}
    >
      <Radio.Content className="w-full items-start gap-3 p-4">
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label className="flex flex-wrap items-center gap-2 font-semibold">
            {title}
            {badge ? (
              <Chip color="accent" size="sm" variant="soft">
                {badge}
              </Chip>
            ) : null}
          </Label>
          {description ? <p className="type-small text-muted">{description}</p> : null}
        </span>
      </Radio.Content>
    </Radio>
  );
}

// --- security (rows 20.7, 20.24) -------------------------------------------------------------

function SecurityStep({ ctx }: { ctx: StepContext }) {
  const { t, locale } = useI18n();
  const status = useMySecurity().data;
  const required = status?.requirement === "required";
  const enrolled = (status?.passkeys ?? 0) > 0 || status?.totp === true;
  const graceEnds = status?.graceEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(status.graceEndsAt))
    : null;
  return (
    <StepShell
      // Enrolment happens inline (the cards hold their own forms), so the step has none.
      formless
      context={
        <>
          <ContextNote title={t("console.onb.security.whyTitle")}>
            {t("console.onb.security.why")}
          </ContextNote>
          <ContextNote title={t("console.onb.security.moneyTitle")}>
            {t("console.onb.security.money")}
          </ContextNote>
        </>
      }
      continueLabel={enrolled ? t("console.onb.continue") : t("console.onb.security.later")}
      illustration="onboarding"
      skippable={false}
      subtitle={
        // Once protected the Alert below says so; the deadline / pitch would contradict it (CON-021).
        enrolled
          ? undefined
          : required
            ? t("console.onb.security.requiredHint", { date: graceEnds ?? "—" })
            : t("console.onb.security.subtitle")
      }
      title={t("console.onb.security.title")}
      onContinue={() => ctx.complete({ later: !enrolled, required })}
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
      <PasskeysCard />
      <TwoFactorCard />
      <p className="type-caption text-muted">{t("console.onb.security.reminder")}</p>
    </StepShell>
  );
}

// --- plan (row 20.7) -------------------------------------------------------------------------

function PlanStep({ ctx }: { ctx: StepContext }) {
  const { t, locale } = useI18n();
  const [plan, setPlan] = useState<AcademyPlanId>(
    () =>
      (str(ctx.answers, "plan") as AcademyPlanId | null) ?? readPlanIntent() ?? MOST_POPULAR_PLAN,
  );
  return (
    <StepShell
      context={
        <>
          <ContextNote title={t("console.onb.plan.trialTitle", { days: TRIAL_DAYS })}>
            {t("console.onb.plan.trial")}
          </ContextNote>
          <ContextNote title={t("console.onb.plan.laterTitle")}>
            {t("console.onb.plan.later")}
          </ContextNote>
        </>
      }
      illustration="payment"
      subtitle={t("console.onb.plan.subtitle", { days: TRIAL_DAYS })}
      title={t("console.onb.plan.title")}
      // The choice is kept on the run; it pre-selects the plan in Checkout when the trial ends.
      onContinue={() => ctx.complete({ plan })}
    >
      <RadioGroup
        aria-label={t("console.onb.plan.title")}
        className="grid gap-2"
        value={plan}
        onChange={(v) => {
          setPlan(v as AcademyPlanId);
          ctx.setAnswers({ plan: v });
        }}
      >
        {SELF_SERVE_PLANS.map((id) => {
          const p = ACADEMY_PLANS[id];
          return (
            <RadioCard
              key={id}
              badge={id === MOST_POPULAR_PLAN ? t("console.onb.plan.popular") : undefined}
              description={t("console.onb.plan.limits", {
                price: formatMoney(academyPlanMonthlyPrice(id), locale),
                athletes: p.limits.athletes ?? 0,
                branches: p.limits.branches ?? 0,
              })}
              title={p.name}
              value={id}
            />
          );
        })}
      </RadioGroup>
    </StepShell>
  );
}

// --- profile (with language + appearance, row 20.7) -----------------------------------------

function ProfileStep({ ctx }: { ctx: StepContext }) {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const structure = useAdminStructure();
  const save = useSaveSettingsValues();
  const saveSettings = useSaveUserSettings();
  const saveAppearance = useSaveAppearanceChoice();
  const tenant = structure.data?.tenant;
  const a = ctx.answers;
  const [name, setName] = useState(str(a, "name") ?? tenant?.name ?? "");
  const [type, setType] = useState<BusinessType>(
    (str(a, "businessType") as BusinessType | null) ?? tenant?.businessType ?? "academy",
  );
  const [country, setCountry] = useState<SignupCountry>(
    (str(a, "country") as SignupCountry | null) ??
      CURRENCY_COUNTRY[tenant?.reportingCurrency ?? ""] ??
      "AE",
  );
  const [athletes, setAthletes] = useState(str(a, "athletes"));
  const [staff, setStaff] = useState(str(a, "staff"));
  const [touched, setTouched] = useState(false);
  // The tenant loads after the first render: take its name unless the owner typed one.
  if (!touched && !name && tenant?.name) setName(tenant.name);
  const languages = ACADEMORIX_LOCALES.list({ includeQa: false });

  const answers = (over: Record<string, string | null> = {}): Answers => ({
    name,
    businessType: type,
    country,
    athletes,
    staff,
    locale,
    mode: theme,
    ...over,
  });
  const nameError = !name.trim()
    ? t("console.onb.profile.nameRequired")
    : name.trim().length > 80
      ? t("console.onb.profile.nameLong")
      : null;

  return (
    <StepShell
      canContinue={!nameError}
      context={
        <>
          <ContextNote title={t("console.onb.profile.whyTitle")}>
            {t("console.onb.profile.why")}
          </ContextNote>
          <ContextNote title={t("console.onb.profile.laterTitle")}>
            {t("console.onb.profile.later")}
          </ContextNote>
        </>
      }
      illustration="onboarding"
      subtitle={t("console.onb.profile.subtitle")}
      title={t("console.onb.profile.title")}
      onContinue={async () => {
        await save.mutateAsync({
          key: "tenant:profile",
          values: {
            name: name.trim(),
            businessType: type,
            reportingCurrency: SIGNUP_COUNTRY_CURRENCY[country],
          },
          idempotencyKey: ctx.writeKey("profile"),
        });
        // The founder's own language and mode (their personal preferences, folded in here).
        if (!ACADEMORIX_LOCALES.get(locale).qa)
          await saveSettings({ "appearance.locale": locale }, ctx.writeKey);
        await saveAppearance({ mode: theme, preset: "academy" }, ctx.writeKey("appearance"));
        await ctx.complete(answers());
      }}
    >
      <TextField
        fullWidth
        isInvalid={touched && Boolean(nameError)}
        isRequired
        value={name}
        onChange={(v) => {
          setTouched(true);
          setName(v);
          ctx.setAnswers(answers({ name: v }));
        }}
      >
        <Label>{t("console.onb.profile.name")}</Label>
        <Input autoComplete="organization" />
        <FieldError>{nameError}</FieldError>
      </TextField>
      <div className="grid gap-4 sm:grid-cols-2">
        <EnumCombobox
          label={t("console.onb.profile.type")}
          options={(Object.keys(BUSINESS_TYPES) as BusinessType[]).map((k) => ({
            id: k,
            label: t.dynamic(`console.onb.businessType.${k}`, BUSINESS_TYPES[k].label),
          }))}
          value={type}
          onChange={(id) => {
            if (!id) return;
            setType(id as BusinessType);
            ctx.setAnswers(answers({ businessType: id }));
          }}
        />
        <div className="space-y-1">
          <EnumCombobox
            description={t("console.onb.profile.countryHint")}
            label={t("console.onb.profile.country")}
            options={SIGNUP_COUNTRIES.map((c) => ({
              id: c,
              label: t.dynamic(`console.signup.country.${c}`, c),
            }))}
            value={country}
            onChange={(id) => {
              if (!id) return;
              setCountry(id as SignupCountry);
              ctx.setAnswers(answers({ country: id }));
            }}
          />
          <InfoTip label={t("console.onb.profile.countryInfoLabel")}>
            {t("console.onb.profile.countryInfo")}
          </InfoTip>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("console.onb.profile.athletes")}</p>
        <ChipRadios
          label={t("console.onb.profile.athletes")}
          options={ATHLETE_BANDS.map((b) => ({
            id: b,
            label: t(`console.onb.band.athletes.${b}`),
          }))}
          value={athletes}
          onChange={(v) => {
            setAthletes(v);
            ctx.setAnswers(answers({ athletes: v }));
          }}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("console.onb.profile.staff")}</p>
        <ChipRadios
          label={t("console.onb.profile.staff")}
          options={STAFF_BANDS.map((b) => ({ id: b, label: t(`console.onb.band.staff.${b}`) }))}
          value={staff}
          onChange={(v) => {
            setStaff(v);
            ctx.setAnswers(answers({ staff: v }));
          }}
        />
      </div>
      <section
        aria-labelledby="onb-you"
        className="grid gap-4 rounded-lg border border-separator p-4 sm:grid-cols-2"
      >
        <h2 className="text-sm font-semibold sm:col-span-2" id="onb-you">
          {t("console.onb.profile.you")}
        </h2>
        <EnumCombobox
          description={t("console.onb.profile.languageHint")}
          label={t("console.onb.step.language")}
          options={languages.map((l) => ({
            id: l.code,
            label: l.beta ? `${l.nativeLabel} · ${t("common.languageBeta")}` : l.nativeLabel,
          }))}
          value={locale}
          onChange={(id) => {
            if (!id) return;
            setLocale(id as AcademorixLocale);
            ctx.setAnswers(answers({ locale: id }));
          }}
        />
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("console.onb.step.appearance")}</p>
          <ViewSegment<Theme>
            ariaLabel={t("console.onb.step.appearance")}
            options={(["light", "dark"] as const).map((m) => ({
              id: m,
              label: t(`theming.mode.${m}`),
            }))}
            value={theme}
            onChange={(m) => {
              setTheme(m);
              ctx.setAnswers(answers({ mode: m }));
            }}
          />
        </div>
      </section>
    </StepShell>
  );
}

// --- sports -----------------------------------------------------------------------------------

function SportsStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const sports = useAdminSports();
  const setEnabled = useSetSportEnabled();
  const current = useMemo(
    () => new Set((sports.data?.sports ?? []).filter((s) => s.enabled).map((s) => s.sportKey)),
    [sports.data],
  );
  const [picked, setPicked] = useState<SportKey[] | null>(
    () => (list(ctx.answers, "sports") as SportKey[] | null) ?? null,
  );
  const value = picked ?? [...current];

  function toggle(key: SportKey) {
    const next = value.includes(key) ? value.filter((s) => s !== key) : [...value, key];
    setPicked(next);
    ctx.setAnswers({ sports: next });
  }

  return (
    <StepShell
      canContinue={value.length > 0}
      context={
        <ContextNote title={t("console.onb.sports.whyTitle")}>
          {t("console.onb.sports.why")}
        </ContextNote>
      }
      illustration="attendance"
      subtitle={t("console.onb.sports.subtitle")}
      title={t("console.onb.sports.title")}
      onContinue={async () => {
        for (const key of SIGNUP_SPORTS) {
          const on = value.includes(key);
          if (on === current.has(key)) continue;
          await setEnabled.mutateAsync({
            sportKey: key,
            enabled: on,
            idempotencyKey: ctx.writeKey(`sport:${key}:${on ? "on" : "off"}`),
          });
        }
        await ctx.complete({ sports: value });
      }}
    >
      <div
        aria-label={t("console.onb.sports.title")}
        className="grid gap-2 sm:grid-cols-2"
        role="group"
      >
        {SIGNUP_SPORTS.map((key) => {
          const on = value.includes(key);
          return (
            <button
              key={key}
              aria-pressed={on}
              className={clsx(
                "flex min-h-14 items-center gap-3 rounded-lg border px-4 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus",
                on
                  ? "border-accent bg-accent-soft/50 font-semibold"
                  : "border-separator hover:bg-surface-secondary",
              )}
              type="button"
              onClick={() => toggle(key)}
            >
              <span
                aria-hidden
                className={clsx(
                  "grid size-5 place-items-center rounded-full border",
                  on ? "border-accent bg-accent text-accent-foreground" : "border-separator",
                )}
              >
                {on ? <Check className="size-3" /> : null}
              </span>
              {t.dynamic(`console.signup.sport.${key}`, sport(key).name)}
            </button>
          );
        })}
      </div>
      {value.length === 0 ? (
        <p className="type-small text-danger" role="alert">
          {t("console.onb.sports.pickOne")}
        </p>
      ) : null}
    </StepShell>
  );
}

// --- branding (row 20.9) ----------------------------------------------------------------------

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
type ColourFormat = "hex" | "rgb" | "hsl";

/** React Aria's colour value for a stored hex / oklch string, or null. */
function ariaColour(v: string) {
  try {
    return parseColor(v);
  } catch {
    return null;
  }
}

function BrandingStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const { draft, setDraft } = useContext(BrandDraft);
  const saved = useTenantTheme().data?.theme ?? null;
  const saveTheme = useSaveAcademyTheme();
  const base: TenantThemeInput = useMemo(
    () =>
      draft ??
      readTenantTheme(saved) ?? { ...EMPTY_TENANT_THEME, logo: { ...EMPTY_TENANT_THEME.logo } },
    [draft, saved],
  );
  const color = base.primary ?? str(ctx.answers, "brandColor") ?? BRAND_SWATCHES[0]!;
  const [format, setFormat] = useState<ColourFormat>("hex");
  const [typed, setTyped] = useState<string | null>(null);
  const picked = ariaColour(color);
  const palette = useMemo(() => brandPalette(picked?.toString("hex") ?? color), [picked, color]);
  // The same check PATCH /tenancy/theme runs: a primary that reads as danger / warning is refused.
  const refused = palette
    ? validateTenantTheme({ ...base, primary: color }, THEME_DEFS).filter(
        (f) => f.severity === "error",
      )
    : [];
  const academyName = useAdminStructure().data?.tenant.name ?? "";
  const [logo, setLogo] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  // The signed URL only exists once the scan is clean (asking earlier is a 400); until then, and
  // while it loads, the browser's own copy of the file stands in.
  const [localLogo, setLocalLogo] = useState<string | null>(null);
  const logoUrl = useLogoUrl(logo?.status === "clean" ? logo.id : null) ?? localLogo;
  // #16: which background the logo is made for, pre-selected from its brightness.
  const [logoSlot, setLogoSlot] = useState<LogoSlot>("light");
  const [suggestedSlot, setSuggestedSlot] = useState<LogoSlot | null>(null);
  useEffect(() => {
    if (!localLogo) return;
    let live = true;
    void suggestLogoSlot(localLogo).then((s) => {
      if (!live || !s) return;
      setSuggestedSlot(s);
      setLogoSlot(s);
    });
    return () => {
      live = false;
    };
  }, [localLogo]);
  const logoChecking = logo?.status === "scanning" || logo?.status === "pending";

  function edit(patch: Partial<TenantThemeInput>) {
    const next = { ...base, ...patch };
    setDraft(next);
    ctx.setAnswers({
      brandColor: next.primary,
      radius: next.radius,
      fontId: next.fontId,
    });
  }
  const pickHex = (hex: string) => {
    setTyped(null);
    edit({ primary: hex.toUpperCase() });
  };

  // Keep the live preview on the saved theme until the founder changes something.
  useEffect(() => {
    if (!draft && str(ctx.answers, "brandColor"))
      setDraft({ ...base, primary: str(ctx.answers, "brandColor") });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- apply a resumed draft once
  }, []);

  const formatted = picked ? picked.toString(format === "hex" ? "hex" : format) : color;
  const typedColour = typed === null ? null : ariaColour(typed);

  return (
    <StepShell
      canContinue={Boolean(palette) && refused.length === 0 && !uploading}
      context={<BrandPreview academyName={academyName} logoUrl={logoUrl} palette={palette} />}
      illustration="onboarding"
      subtitle={t("console.onb.branding.subtitle")}
      title={t("console.onb.branding.title")}
      onContinue={async () => {
        const brandColor = (picked?.toString("hex") ?? color).toUpperCase();
        // The academy theme is the brand colour's one source (#18): the console, app, bootstrap
        // and emails all read it. The secondary stays derived from the primary (the palette shows
        // it), radius and font as chosen.
        // The key follows the payload: a retry after a failed save (e.g. the logo finished its
        // virus scan meanwhile) is a new write, never a replay of the first answer (CON-035).
        const saved = await saveTheme(
          (cur) => ({
            primary: brandColor,
            radius: base.radius,
            fontId: base.fontId,
            ...(logo ? { logo: { ...cur.logo, [logoSlot]: logo.id } } : {}),
          }),
          ctx.writeKey(`theme:${payloadDigest({ brandColor, r: base.radius, f: base.fontId, l: logo?.id, logoSlot })}`),
        );
        // Never move on with the logo silently dropped: say so and keep the file for the retry.
        if (logo && saved.theme?.logo[logoSlot] !== logo.id)
          throw new Error(t("console.onb.branding.logoNotSaved"));
        // The console shell reads the academy theme from Member Config: drop the copy cached from
        // before this save so the next load shows the saved colours, not the old ones (#20).
        clearMemberCaches();
        await ctx.complete({
          brandColor,
          radius: base.radius,
          fontId: base.fontId,
          logo: logo?.id ?? null,
        });
      }}
    >
      <section aria-labelledby="onb-colour" className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-sm font-medium" id="onb-colour">
          {t("console.onb.branding.colour")}
          <InfoTip label={t("console.onb.branding.colourInfoLabel")}>
            {t("console.onb.branding.colourInfo")}
          </InfoTip>
        </h2>
        <div
          aria-label={t("console.onb.branding.swatches")}
          className="flex flex-wrap gap-2"
          role="group"
        >
          {BRAND_SWATCHES.map((c) => (
            <button
              key={c}
              aria-label={c}
              aria-pressed={color.toUpperCase() === c}
              className={clsx(
                "size-9 rounded-full border-2 outline-none focus-visible:ring-2 focus-visible:ring-focus",
                color.toUpperCase() === c ? "border-foreground" : "border-transparent",
              )}
              style={{ backgroundColor: c }}
              type="button"
              onClick={() => pickHex(c)}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <ColorPicker
            value={picked ?? parseColor("#7f7f7f")}
            onChange={(c) => pickHex(c.toString("hex"))}
          >
            <ColorPicker.Trigger className="gap-3">
              <ColorSwatch size="lg" />
              <span className="text-start text-sm">{t("console.onb.branding.custom")}</span>
            </ColorPicker.Trigger>
            <ColorPicker.Popover className="gap-2">
              <ColorArea
                aria-label={t("console.onb.branding.colour")}
                className="max-w-full"
                colorSpace="hsb"
                xChannel="saturation"
                yChannel="brightness"
              >
                <ColorArea.Thumb />
              </ColorArea>
              <ColorSlider
                aria-label={t("console.onb.branding.colour")}
                channel="hue"
                className="px-1"
                colorSpace="hsb"
              >
                <ColorSlider.Track>
                  <ColorSlider.Thumb />
                </ColorSlider.Track>
              </ColorSlider>
            </ColorPicker.Popover>
          </ColorPicker>
          <ViewSegment<ColourFormat>
            ariaLabel={t("console.onb.branding.format")}
            options={(["hex", "rgb", "hsl"] as const).map((f) => ({
              id: f,
              label: f.toUpperCase(),
            }))}
            size="sm"
            value={format}
            onChange={(f) => {
              setFormat(f);
              setTyped(null);
            }}
          />
          <TextField
            className="min-w-48 flex-1"
            isInvalid={typed !== null && !typedColour}
            value={typed ?? formatted}
            onChange={(v) => {
              setTyped(v);
              const c = ariaColour(v);
              if (c) edit({ primary: c.toString("hex").toUpperCase() });
            }}
          >
            <Label>{t("console.onb.branding.value")}</Label>
            <Input dir="ltr" />
            <FieldError>{t("console.onb.branding.valueInvalid")}</FieldError>
          </TextField>
        </div>
        {refused.map((f) => (
          <p key={f.code} className="type-small text-danger" role="alert">
            {t.dynamic(`theming.finding.${f.code}`, f.code, {
              colour: f.expected ? t.dynamic(`theming.semantic.${f.expected}`, f.expected) : "",
              mode: "",
            })}
          </p>
        ))}
      </section>

      {palette ? (
        <section aria-labelledby="onb-palette" className="space-y-2">
          <h2 className="text-sm font-medium" id="onb-palette">
            {t("console.onb.branding.palette")}
          </h2>
          <ol className="grid grid-cols-11 overflow-hidden rounded-md border border-separator">
            {PALETTE_STEPS.map((s) => (
              <li
                key={s}
                aria-label={`${s} ${palette.shades[s]}`}
                className="h-9"
                style={{ backgroundColor: palette.shades[s] }}
                title={`${s} · ${palette.shades[s]}`}
              />
            ))}
          </ol>
          <div className="type-caption flex flex-wrap items-center gap-2 text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-3 rounded-full"
                style={{ backgroundColor: palette.secondary }}
              />
              {t("console.onb.branding.secondary")}
            </span>
            {(["light", "dark"] as const).map((m) => (
              <Chip
                key={m}
                color={palette[m].ratio >= 4.5 ? "success" : "warning"}
                size="sm"
                variant="soft"
              >
                {t("console.onb.branding.contrastChip", {
                  mode: t(`theming.mode.${m}`),
                  ratio: palette[m].ratio.toFixed(1),
                })}
              </Chip>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <EnumCombobox
          description={t("console.onb.branding.fontHint")}
          label={t("theming.branding.font")}
          options={[
            { id: "", label: t("theming.branding.font.default") },
            ...THEME_DEFS.fonts.list.map((f) => ({ id: f.id, label: f.label })),
          ]}
          value={base.fontId ?? ""}
          onChange={(id) => edit({ fontId: id || null })}
        />
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("theming.branding.radius")}</p>
          <ViewSegment<RadiusStep>
            ariaLabel={t("theming.branding.radius")}
            options={RADIUS_STEP_IDS.map((r) => ({
              id: r,
              label: t(`theming.branding.radius.${r}`),
            }))}
            size="sm"
            value={base.radius}
            onChange={(radius) => edit({ radius })}
          />
        </div>
      </div>

      <div className="space-y-1">
        <FileDropzone
          accept={LOGO_TYPES}
          label={t("console.onb.branding.logo")}
          purpose="brand_logo"
          value={logo}
          onBusyChange={setUploading}
          onChange={setLogo}
          onPreviewChange={setLocalLogo}
        />
        {logo ? (
          <div className="space-y-1 pt-1">
            <p className="text-sm font-medium" id="onb-logo-slot">
              {t("console.onb.branding.logoSlot")}
            </p>
            <ViewSegment<LogoSlot>
              ariaLabel={t("console.onb.branding.logoSlot")}
              options={[
                { id: "light", label: t("theming.branding.logo.light") },
                { id: "dark", label: t("theming.branding.logo.dark") },
              ]}
              size="sm"
              value={logoSlot}
              onChange={setLogoSlot}
            />
            {suggestedSlot ? (
              <p className="type-small text-muted">
                {t(`console.onb.branding.logoLooks.${suggestedSlot}`)}
              </p>
            ) : null}
          </div>
        ) : null}
        <p aria-live="polite" className="type-small text-muted">
          {logoChecking
            ? t("console.onb.branding.logoChecking")
            : t("console.onb.branding.logoHint")}
        </p>
      </div>
    </StepShell>
  );
}

/** The context panel's live preview: the frame around it already wears the draft theme. */
function BrandPreview({
  academyName,
  logoUrl,
  palette,
}: {
  academyName: string;
  logoUrl: string | null | undefined;
  palette: ReturnType<typeof brandPalette>;
}) {
  const { t } = useI18n();
  return (
    <figure aria-label={t("console.onb.branding.preview")} className="space-y-2">
      <figcaption className="text-sm font-semibold">{t("console.onb.branding.preview")}</figcaption>
      <div className="overflow-hidden rounded-lg border border-separator bg-surface">
        <div className="flex items-center gap-2 bg-accent px-3 py-2 text-accent-foreground">
          {logoUrl ? (
            <img alt="" className="size-5 rounded-sm bg-surface object-contain" src={logoUrl} />
          ) : (
            <span className="size-5 rounded-full bg-accent-foreground/80" />
          )}
          <span className="truncate text-sm font-semibold">
            {academyName || t("console.onb.branding.yourAcademy")}
          </span>
        </div>
        <div className="space-y-2 p-3">
          <div className="h-2 w-3/4 rounded-full bg-surface-secondary" />
          <div className="h-2 w-1/2 rounded-full bg-surface-secondary" />
          <div className="flex items-center gap-2">
            <span className="inline-flex rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-soft-foreground">
              {t("console.onb.branding.chip")}
            </span>
            <Button size="sm">{t("console.onb.branding.button")}</Button>
          </div>
        </div>
      </div>
      <p className="type-caption text-muted">
        {palette ? t("console.onb.branding.previewHint") : t("console.onb.branding.valueInvalid")}
      </p>
    </figure>
  );
}

// --- structure --------------------------------------------------------------------------------

function StructureStep({ ctx }: { ctx: StepContext }) {
  const { t, locale } = useI18n();
  const structure = useAdminStructure();
  const aiSettings = useAiSettings();
  const describe = useAssistantRun();
  // "Describe it" is the default only while the academy's AI is on; manual is always there.
  const aiOn = !!aiSettings.data?.enabled;
  const [mode, setMode] = useState<"describe" | "manual" | null>(null);
  const tab = aiOn ? (mode ?? "describe") : "manual";
  const [description, setDescription] = useState("");
  const [drafted, setDrafted] = useState<"ok" | "failed" | null>(null);
  const sports = useAdminSports();
  const plan = useAcademyPlan();
  const applyStructure = useApplyOnboardingStructure();

  const org = structure.data?.organizations[0] ?? null;
  const mainBranch = org?.branches[0]?.branch ?? null;
  const region = structure.data?.regions[0] ?? null;
  const enabledSports = useMemo<SportKey[]>(
    () =>
      (sports.data?.sports ?? [])
        .filter((s) => s.enabled && s.sportKey !== "generic")
        .map((s) => s.sportKey),
    [sports.data],
  );
  const maxBranches = plan.data?.limits?.branches ?? null;
  const season0 = useMemo(() => defaultSeason(new Date()), []);

  const a = ctx.answers;
  const [branches, setBranches] = useState<string[]>(
    () =>
      list(a, "branches") ??
      (mainBranch ? [mainBranch.name] : [t("console.onb.structure.mainBranch")]),
  );
  // One city per branch row (the domain requires one); a new row starts with the first row's.
  const [cities, setCities] = useState<string[]>(() => {
    const saved = list(a, "cities");
    return branches.map((_, i) => saved?.[i] ?? (i === 0 ? (mainBranch?.city ?? "") : ""));
  });
  const [cityMissing, setCityMissing] = useState<number[]>([]);
  const [seasonName, setSeasonName] = useState(str(a, "seasonName") ?? season0.name);
  const [ages, setAges] = useState<Record<string, string[]>>(() => {
    const raw = str(a, "ages");
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  });
  const agesFor = (s: SportKey) => ages[s] ?? [...STRUCTURE_TEMPLATES[s].defaults];
  const teams = templateTeams(enabledSports.map((s) => ({ sport: s, ageGroups: agesFor(s) })));
  const overLimit = maxBranches !== null && branches.length > maxBranches;
  // Rows the owner opened or closed; until then the default (all open up to 3 sports, else the first).
  const [openSports, setOpenSports] = useState<Record<string, boolean>>({});
  const defaultOpen = initiallyOpen(enabledSports);

  const answers = (
    over: Partial<{
      branches: string[];
      cities: string[];
      seasonName: string;
      ages: Record<string, string[]>;
    }>,
  ): Answers => ({
    branches: over.branches ?? branches,
    cities: over.cities ?? cities,
    seasonName: over.seasonName ?? seasonName,
    ages: JSON.stringify(over.ages ?? ages),
  });

  function setBranch(i: number, v: string) {
    const next = branches.map((b, j) => (j === i ? v : b));
    setBranches(next);
    ctx.setAnswers(answers({ branches: next }));
  }

  function setCity(i: number, v: string) {
    const next = cities.map((c, j) => (j === i ? v : c));
    setCities(next);
    setCityMissing((m) => m.filter((j) => j !== i));
    ctx.setAnswers(answers({ cities: next }));
  }

  function setAllAges(s: SportKey, all: boolean) {
    const next = { ...ages, [s]: all ? [...STRUCTURE_TEMPLATES[s].ageGroups] : [] };
    setAges(next);
    ctx.setAnswers(answers({ ages: next }));
  }

  function toggleAge(s: SportKey, g: string) {
    const cur = agesFor(s);
    const next = { ...ages, [s]: cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g] };
    setAges(next);
    ctx.setAnswers(answers({ ages: next }));
  }

  /** Prefill the manual form from a draft: it becomes the editable preview; nothing is created yet. */
  function prefill(d: StructureDraft) {
    const nextBranches = d.branches.length
      ? d.branches.slice(0, maxBranches ?? undefined)
      : branches;
    const nextCities = nextBranches.map((_, i) => cities[i] ?? cities[0] ?? "");
    setCities(nextCities);
    const nextSeason = d.seasonName ?? seasonName;
    const nextAges = d.sports.length
      ? Object.fromEntries(
          enabledSports.map((s) => [s, d.sports.find((x) => x.sport === s)?.ageGroups ?? []]),
        )
      : ages;
    setBranches(nextBranches);
    setSeasonName(nextSeason);
    setAges(nextAges);
    ctx.setAnswers(
      answers({
        branches: nextBranches,
        cities: nextCities,
        seasonName: nextSeason,
        ages: nextAges,
      }),
    );
  }

  async function draftFromDescription() {
    try {
      const r = await describe.mutateAsync({
        capability: "onboarding.structure",
        locale: assistantLocale(locale),
        text: description.trim(),
      });
      if (r.structure) prefill(r.structure);
      setDrafted(r.structure ? "ok" : "failed");
    } catch {
      setDrafted("failed");
    }
    setMode("manual");
  }

  async function apply() {
    if (!org || !region) throw new Error(t("console.onb.structure.notReady"));
    const { rows, missing } = branchRows(branches, cities, maxBranches);
    setCityMissing(missing);
    if (missing.length)
      throw Object.assign(new Error(t("console.onb.structure.cityRequired")), {
        name: "CityRequired",
      });
    // One request: the server checks everything first, then writes branches, the school year and
    // the teams, reusing what exists (the first row is the existing main branch).
    const body = {
      organizationScopeId: org.organization.scopeId,
      regionId: region.id,
      sports: enabledSports,
      branches: rows.map(({ name, city }, i) => {
        const existing = org.branches.find((b, j) => (i === 0 ? j === 0 : b.branch.name === name));
        return { ...(existing ? { scopeId: existing.branch.scopeId } : {}), name, city };
      }),
      season: {
        name: seasonName.trim() || season0.name,
        startsOn: season0.startsOn,
        endsOn: season0.endsOn,
        ageCutoff: `${season0.startsOn.slice(0, 4)}-12-31`,
      },
      teams: teams.map((tm) => ({
        name: templateTeamName(
          t.dynamic(`console.signup.sport.${tm.sport}`, sport(tm.sport).name),
          tm.ageGroup,
        ),
        sportKey: tm.sport,
        ageGroup: tm.ageGroup,
        level: "development",
        capacity: STRUCTURE_TEMPLATES[tm.sport].capacity,
      })),
    };
    const r = await applyStructure.mutateAsync({
      ...body,
      idempotencyKey: ctx.writeKey(`structure:${payloadDigest(body)}`),
    });
    await ctx.complete({
      ...answers({}),
      teams: r.teamsCreated + r.teamsSkipped,
      branchCount: rows.length,
    });
  }

  return (
    <StepShell
      busyText={t("console.onb.structure.creating", {
        branches: branches.filter((b) => b.trim()).length,
        teams: teams.length,
      })}
      canContinue={tab === "manual" && branches.some((b) => b.trim())}
      context={
        <ContextNote title={t("console.onb.structure.whyTitle")}>
          {t("console.onb.structure.why")}
        </ContextNote>
      }
      footnote={
        tab === "manual" ? (
          <span role="status">
            {t("console.onb.structure.preview", { teams: teams.length, branch: branches[0] ?? "" })}
          </span>
        ) : undefined
      }
      illustration="empty-schedule"
      subtitle={t("console.onb.structure.subtitle")}
      title={t("console.onb.structure.title")}
      onContinue={async () => {
        try {
          await apply();
        } catch (e) {
          if (e instanceof Error && e.name === "CityRequired") throw e;
          throw new Error(errorText(e, t("console.onb.error")), { cause: e });
        }
      }}
    >
      {aiOn ? (
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setMode(k === "describe" ? "describe" : "manual")}
        >
          <Tabs.List aria-label={t("console.onb.structure.mode")}>
            <Tabs.Tab id="describe">{t("console.onb.structure.mode.describe")}</Tabs.Tab>
            <Tabs.Tab id="manual">{t("console.onb.structure.mode.manual")}</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel className="space-y-3 pt-3" id="describe">
            <TextField value={description} onChange={setDescription}>
              <Label>{t("console.onb.structure.describe.label")}</Label>
              <TextArea maxLength={STRUCTURE_DESCRIPTION_MAX} rows={4} />
              <Description>{t("console.onb.structure.describe.hint")}</Description>
            </TextField>
            <Button
              isDisabled={!description.trim()}
              isPending={describe.isPending}
              variant="secondary"
              onPress={() => void draftFromDescription()}
            >
              <Sparkles aria-hidden className="size-4" />
              {t("console.onb.structure.describe.draft")}
            </Button>
          </Tabs.Panel>
          <Tabs.Panel id="manual">{null}</Tabs.Panel>
        </Tabs>
      ) : null}
      {tab === "manual" ? (
        <>
          {drafted ? (
            <p
              className={clsx(
                "type-small inline-flex items-center gap-1.5",
                drafted === "ok" ? "text-muted" : "text-warning",
              )}
              role="status"
            >
              <Sparkles aria-hidden className="size-3.5" />
              {drafted === "ok"
                ? t("console.onb.structure.describe.drafted")
                : t("console.onb.structure.describe.failed")}
            </p>
          ) : null}
          <section aria-labelledby="onb-branches" className="space-y-2">
            <h2 className="text-sm font-medium" id="onb-branches">
              {t("console.onb.structure.branches")}
            </h2>
            <ul className="space-y-2">
              {branches.map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <TextField className="flex-1" value={b} onChange={(v) => setBranch(i, v)}>
                    <Label className="sr-only">
                      {t("console.onb.structure.branchName", { n: i + 1 })}
                    </Label>
                    <Input />
                  </TextField>
                  <TextField
                    className="w-40"
                    isInvalid={cityMissing.includes(i)}
                    value={cities[i] ?? ""}
                    onChange={(v) => setCity(i, v)}
                  >
                    <Label className="sr-only">
                      {t("console.onb.structure.branchCity", { n: i + 1 })}
                    </Label>
                    <Input placeholder={t("console.onb.structure.cityPlaceholder")} />
                    <FieldError>{t("console.onb.structure.cityRequired")}</FieldError>
                  </TextField>
                  {i > 0 ? (
                    <Button
                      isIconOnly
                      aria-label={t("console.onb.structure.removeBranch", {
                        name: b || String(i + 1),
                      })}
                      variant="ghost"
                      onPress={() => {
                        const next = branches.filter((_, j) => j !== i);
                        const nextCities = cities.filter((_, j) => j !== i);
                        setBranches(next);
                        setCities(nextCities);
                        setCityMissing([]);
                        ctx.setAnswers(answers({ branches: next, cities: nextCities }));
                      }}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                isDisabled={maxBranches !== null && branches.length >= maxBranches}
                size="sm"
                variant="secondary"
                onPress={() => {
                  const next = [...branches, ""];
                  const nextCities = [...cities, cities[0] ?? ""];
                  setBranches(next);
                  setCities(nextCities);
                  ctx.setAnswers(answers({ branches: next, cities: nextCities }));
                }}
              >
                <Plus aria-hidden className="size-4" />
                {t("console.onb.structure.addBranch")}
              </Button>
              {maxBranches !== null ? (
                <span className={clsx("type-caption", overLimit ? "text-warning" : "text-muted")}>
                  {t("console.onb.structure.branchLimit", {
                    max: maxBranches,
                    plan: plan.data?.name ?? "",
                  })}
                </span>
              ) : null}
            </div>
          </section>

          <TextField
            value={seasonName}
            onChange={(v) => {
              setSeasonName(v);
              ctx.setAnswers(answers({ seasonName: v }));
            }}
          >
            <Label>{t("console.onb.structure.season")}</Label>
            <Input />
            <Description>
              {t("console.onb.structure.seasonHint", {
                start: season0.startsOn,
                end: season0.endsOn,
              })}
            </Description>
          </TextField>

          <section aria-labelledby="onb-teams" className="space-y-3">
            <h2 className="text-sm font-medium" id="onb-teams">
              {t("console.onb.structure.teams")}
            </h2>
            {enabledSports.length === 0 ? (
              <p className="type-small text-muted">{t("console.onb.structure.noSports")}</p>
            ) : (
              enabledSports.map((s) => (
                <SportTeamsRow
                  key={s}
                  ageGroups={STRUCTURE_TEMPLATES[s].ageGroups}
                  chosen={agesFor(s)}
                  name={t.dynamic(`console.signup.sport.${s}`, sport(s).name)}
                  open={openSports[s] ?? defaultOpen.includes(s)}
                  onOpenChange={(o) => setOpenSports((m) => ({ ...m, [s]: o }))}
                  onSetAll={(all) => setAllAges(s, all)}
                  onToggle={(g) => toggleAge(s, g)}
                />
              ))
            )}
          </section>
        </>
      ) : null}
    </StepShell>
  );
}

// --- staff (row 20.11) ------------------------------------------------------------------------

type InviteRole = "coach" | "head_coach" | "front_desk";

// The tag's remove button is named "<its label> <tag text>" by React Aria: its label is a bare
// "Remove" so the address is not repeated ("Remove X X").
function StaffStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const structure = useAdminStructure();
  const businessType = structure.data?.tenant.businessType ?? "academy";
  const invite = useCreateStaffInvite();
  const teams = useMemo(
    () =>
      (structure.data?.organizations ?? []).flatMap((o) =>
        o.branches.flatMap((b) => b.teams.map((x) => ({ id: x.team.id, name: x.team.name }))),
      ),
    [structure.data],
  );
  // The run keeps the draft list until sent; once sent only the count stays (iam holds the rest).
  const [emails, setEmails] = useState<string[]>(() => list(ctx.answers, "emails") ?? []);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState<string[]>([]);
  const [role, setRole] = useState<InviteRole>(
    (str(ctx.answers, "role") as InviteRole | null) ?? "coach",
  );
  const [team, setTeam] = useState<string>(str(ctx.answers, "team") ?? "");
  const [sent, setSent] = useState<Set<string>>(new Set());

  const remember = (next: { emails?: string[]; role?: InviteRole; team?: string }) =>
    ctx.setAnswers({
      emails: next.emails ?? emails,
      role: next.role ?? role,
      team: next.team ?? team,
    });

  /** Turn what's typed or pasted into tokens; separators commit, the rest stays in the box. */
  function take(value: string, commit: boolean) {
    const parts = commit ? value : value.replace(/[^,;\s]*$/, "");
    const rest = commit ? "" : value.slice(parts.length);
    if (!parts.trim()) {
      setText(value);
      return;
    }
    const parsed = parseInviteEmails(parts);
    const next = [...emails, ...parsed.emails.filter((e) => !emails.includes(e))];
    setEmails(next);
    setInvalid(parsed.invalid);
    setText(parsed.invalid.join(" ") + (rest ? ` ${rest}` : ""));
    remember({ emails: next });
  }

  const pending = emails.filter((e) => !sent.has(e));
  const noTeams = role !== "front_desk" && teams.length === 0;

  return (
    <StepShell
      canContinue={invalid.length === 0 && !text.trim()}
      context={
        <>
          <ContextNote title={t("console.onb.staff.whyTitle")}>
            {t("console.onb.staff.why")}
          </ContextNote>
          <ContextNote title={t("console.onb.staff.namesTitle")}>
            {t("console.onb.staff.names")}
          </ContextNote>
        </>
      }
      continueLabel={
        pending.length
          ? t("console.onb.staff.send", { n: pending.length })
          : t("console.onb.continue")
      }
      illustration="attendance"
      subtitle={t("console.onb.staff.subtitle")}
      title={t("console.onb.staff.title")}
      onContinue={async () => {
        for (const email of pending) {
          try {
            await invite.mutateAsync({
              email,
              role,
              ...(role !== "front_desk" && team ? { teamIds: [team as never] } : {}),
              idempotencyKey: ctx.writeKey(`invite:${email}`),
            });
            setSent((s) => new Set(s).add(email));
          } catch (e) {
            throw new Error(`${email}: ${errorText(e, t("console.onb.error"))}`, { cause: e });
          }
        }
        // The invitees' emails stay in iam; the run keeps only the count and the role.
        await ctx.complete({ invited: emails.length, role });
      }}
    >
      <div className="space-y-2">
        <TextField
          isInvalid={invalid.length > 0}
          value={text}
          onChange={(v) => take(v, false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              e.preventDefault();
              take(text, true);
            } else if (e.key === "Backspace" && !text && emails.length) {
              const next = emails.slice(0, -1);
              setEmails(next);
              remember({ emails: next });
            }
          }}
          onBlur={() => text.trim() && take(text, true)}
        >
          <Label>{t("console.onb.staff.emails")}</Label>
          <Input
            autoComplete="off"
            dir="ltr"
            placeholder={t("console.onb.staff.emailsPlaceholder")}
          />
          <Description>{t("console.onb.staff.emailsHint")}</Description>
          <FieldError>
            {t("console.onb.staff.emailsInvalid", {
              // `text` holds every rejected token plus the one still being typed.
              list: text.split(/[,;\s]+/).filter(Boolean).join(", ") || invalid.join(", "),
            })}
          </FieldError>
        </TextField>
        {emails.length ? (
          <TagGroup
            aria-label={t("console.onb.staff.emails")}
            size="sm"
            onRemove={(keys) => {
              const next = emails.filter((e) => !keys.has(e));
              setEmails(next);
              remember({ emails: next });
            }}
          >
            <TagGroup.List>
              {emails.map((e) => (
                <Tag key={e} id={e} textValue={e}>
                  <span dir="ltr">{e}</span>
                  {sent.has(e) ? (
                    <CircleCheckFill
                      aria-label={t("console.onb.staff.sent")}
                      className="size-3.5 text-success"
                    />
                  ) : (
                    <Tag.RemoveButton aria-label={t("console.onb.staff.removeWord")} />
                  )}
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <EnumCombobox
          label={t("console.onb.staff.role")}
          options={(["coach", "head_coach", "front_desk"] as const)
            .filter((k) => roleAllowedFor(businessType, k))
            .map((k) => ({ id: k, label: t(`console.onb.staff.role.${k}`) }))}
          value={role}
          onChange={(id) => {
            if (!id) return;
            setRole(id as InviteRole);
            remember({ role: id as InviteRole });
          }}
        />
        {role !== "front_desk" ? (
          <EnumCombobox
            description={t("console.onb.staff.teamHint")}
            isDisabled={noTeams}
            label={t("console.onb.staff.team")}
            options={[
              { id: "", label: t("console.onb.staff.anyTeam") },
              ...teams.map((x) => ({ id: x.id, label: x.name })),
            ]}
            value={team}
            onChange={(id) => {
              setTeam(id ?? "");
              remember({ team: id ?? "" });
            }}
          />
        ) : null}
      </div>
      <p className="type-caption text-muted">{t("console.onb.staff.hint")}</p>
    </StepShell>
  );
}

// --- fees (rows 20.6, 20.12) ------------------------------------------------------------------

const METHOD_ICON: Record<OnboardingPaymentMethod, ComponentType<SVGProps<SVGSVGElement>>> = {
  card: CreditCard,
  apple_pay: LogoApple,
  bank_transfer: ArrowRightArrowLeft,
  cash: Wallet,
};
const ONLINE = (m: string) => m === "card" || m === "apple_pay";

function FeesStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const run = ctx.journey.run;
  const structure = useAdminStructure();
  const entities = useBusinessEntities();
  const createEntity = useCreateBusinessEntity();
  const save = useSaveSettingsValues();
  const startConnect = useStartConnectOnboarding();
  const existingStripe = useLinkExistingStripe("/onboarding/academy");
  useConnectOAuthReturn();
  const security = useMySecurity().data;
  const secured = (security?.passkeys ?? 0) > 0 || security?.totp === true;
  const country =
    (run?.answers.profile?.country as SignupCountry | undefined) ??
    CURRENCY_COUNTRY[structure.data?.tenant.reportingCurrency ?? ""] ??
    "AE";
  const tax = onboardingTax(country);
  const registrable = vatRegistrable(country);
  const a = ctx.answers;
  const [methods, setMethods] = useState<string[]>(list(a, "methods") ?? ["card", "cash"]);
  const [offline, setOffline] = useState(a?.offline === true);
  const [legalName, setLegalName] = useState(
    str(a, "legalName") ?? structure.data?.tenant.name ?? "",
  );
  const [vatStatus, setVatStatus] = useState<VatStatus>(
    (str(a, "vatStatus") as VatStatus | null) ?? "not_registered",
  );
  const [taxNumber, setTaxNumber] = useState(str(a, "taxNumber") ?? "");
  const [taxTouched, setTaxTouched] = useState(false);
  const [proration, setProration] = useState(str(a, "proration") ?? "daily");
  const wantsCard = methods.includes("card") && !offline;
  const connect = useConnectStatus(wantsCard);
  const hasEntity = (entities.data ?? []).length > 0;

  const answers = (over: Record<string, unknown> = {}): Answers =>
    ({
      methods,
      offline,
      legalName,
      vatStatus,
      taxNumber,
      proration,
      country,
      ...over,
    }) as Answers;
  const toggleMethod = (m: string, on: boolean) => {
    const next = on ? [...methods, m] : methods.filter((x) => x !== m);
    setMethods(next);
    ctx.setAnswers(answers({ methods: next }));
  };

  async function openConnect() {
    try {
      const back = `${window.location.origin}/onboarding/academy`;
      const r = await startConnect.mutateAsync({ returnUrl: back, refreshUrl: back, country });
      window.location.assign(r.url);
    } catch (e) {
      throw new Error(errorText(e, t("console.onb.fees.connectUnavailable")), { cause: e });
    }
  }
  const [connectError, setConnectError] = useState<string | null>(null);

  const usedMethods = offline ? methods.filter((m) => !ONLINE(m)) : methods;
  // VAT is optional: only a registered academy gives a number, checked against its country's
  // format once typed — never red before the founder has said they're registered.
  const askNumber = registrable && vatStatus === "registered" && !hasEntity;
  const numberValid = !askNumber || vatNumberValid(country, taxNumber);
  const showNumberError = askNumber && (taxTouched || taxNumber.length > 0) && !numberValid;

  return (
    <StepShell
      canContinue={usedMethods.length > 0 && numberValid}
      context={
        <>
          <ContextNote title={t("console.onb.fees.whyTitle")}>
            {t("console.onb.fees.why")}
          </ContextNote>
          <ContextNote title={t("console.onb.fees.taxWhyTitle")}>
            {t("console.onb.fees.taxWhy")}
          </ContextNote>
        </>
      }
      illustration="payment"
      subtitle={t("console.onb.fees.subtitle")}
      title={t("console.onb.fees.title")}
      onContinue={async () => {
        await save.mutateAsync({
          key: "tenant:payments",
          values: { methods: usedMethods, collectOffline: offline },
          idempotencyKey: ctx.writeKey("payments"),
        });
        await save.mutateAsync({
          key: "tenant:memberships",
          values: { proration },
          idempotencyKey: ctx.writeKey("memberships"),
        });
        if (!hasEntity && legalName.trim())
          await createEntity.mutateAsync({
            legalName: legalName.trim(),
            country,
            type: "company",
            vatNumber: askNumber ? normaliseVatNumber(taxNumber) : null,
            crNumber: null,
            address: "",
            idempotencyKey: ctx.writeKey("entity"),
          });
        await ctx.complete(answers({ methods: usedMethods }));
      }}
    >
      <section aria-labelledby="onb-methods" className="space-y-3">
        <h2 className="text-sm font-medium" id="onb-methods">
          {t("console.onb.fees.methods")}
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {ONBOARDING_PAYMENT_METHODS.map((m) => {
            const Icon = METHOD_ICON[m];
            const off = offline && ONLINE(m);
            return (
              <Checkbox
                key={m}
                className="rounded-lg border border-separator data-[selected=true]:border-accent"
                isDisabled={off}
                isSelected={methods.includes(m) && !off}
                onChange={(on) => toggleMethod(m, on)}
              >
                <Checkbox.Content className="flex w-full flex-1 items-center gap-2 p-3">
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                  <Label className="flex-1">{t(`console.onb.fees.method.${m}`)}</Label>
                  {ONLINE(m) ? (
                    <Chip size="sm" variant="soft">
                      {t("console.onb.fees.viaStripe")}
                    </Chip>
                  ) : null}
                </Checkbox.Content>
              </Checkbox>
            );
          })}
        </div>
        <div className="rounded-lg border border-separator p-3">
          <Switch
            className="flex-row items-start gap-3"
            isSelected={offline}
            onChange={(on) => {
              setOffline(on);
              ctx.setAnswers(answers({ offline: on }));
            }}
          >
            <Switch.Content className="items-start">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <span className="flex flex-col gap-0.5">
                <Label>{t("console.onb.fees.offline")}</Label>
                <Description>{t("console.onb.fees.offlineHint")}</Description>
              </span>
            </Switch.Content>
          </Switch>
        </div>
        {usedMethods.length === 0 ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t("console.onb.fees.noMethod")}</Alert.Title>
            </Alert.Content>
          </Alert>
        ) : null}
      </section>

      {wantsCard ? (
        <Alert status={connect.data?.state === "active" ? "success" : "accent"}>
          <Alert.Indicator>
            <CreditCard aria-hidden className="size-4" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>{t("console.onb.fees.connect")}</Alert.Title>
            <Alert.Description>
              {connect.data?.state === "active"
                ? t("console.onb.fees.connectActive")
                : !secured
                  ? t("console.onb.fees.connectNeedsSecurity")
                  : connect.data?.state === "onboarding" || connect.data?.state === "restricted"
                    ? `${t("console.onb.fees.connectInProgress", {
                        due: connect.data.currentlyDue.length,
                      })} ${t("console.onb.fees.connectLater")}`
                    : t("console.onb.fees.connectHint")}
            </Alert.Description>
            {connectError ? (
              <p className="type-small text-danger" role="alert">
                {connectError}
              </p>
            ) : null}
          </Alert.Content>
          {connect.data?.state === "active" ? (
            <Chip color="success" size="sm" variant="soft">
              {t("console.onb.fees.connected")}
            </Chip>
          ) : (
            <Button
              // Money moment: Connect needs a passkey or two-step verification first.
              isDisabled={!secured}
              isPending={startConnect.isPending}
              size="sm"
              variant="secondary"
              onPress={() => {
                setConnectError(null);
                openConnect().catch((e: unknown) =>
                  setConnectError(e instanceof Error ? e.message : String(e)),
                );
              }}
            >
              {connect.data && connect.data.state !== "not_started"
                ? t("console.onb.fees.connectContinue")
                : t("console.onb.fees.connectStart")}
            </Button>
          )}
          {connect.data?.state === "not_started" ? (
            <Button
              isDisabled={!secured}
              isPending={existingStripe.isPending}
              size="sm"
              variant="tertiary"
              onPress={() => void existingStripe.open()}
            >
              {t("console.settings.connect.haveAccount")}
            </Button>
          ) : null}
        </Alert>
      ) : null}

      <section aria-labelledby="onb-tax" className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-sm font-medium" id="onb-tax">
          {t("console.onb.fees.tax")}
          <InfoTip label={t("console.onb.fees.taxInfoLabel")}>
            {tax.rateBps > 0
              ? t("console.onb.fees.taxRate", {
                  rate: tax.rateBps / 100,
                  country: t.dynamic(`console.signup.country.${country}`, country),
                })
              : t("console.onb.fees.taxNone", {
                  country: t.dynamic(`console.signup.country.${country}`, country),
                })}
            {tax.zatca ? ` ${t("console.onb.fees.zatca")}` : ""}
          </InfoTip>
        </h2>
        {hasEntity ? (
          <div className="space-y-1">
            <p className="type-small flex items-center gap-1.5">
              <Check aria-hidden className="size-4 text-success" />
              {t("console.onb.fees.entityExists", { name: entities.data?.[0]?.legalName ?? "" })}
            </p>
            {registrable ? (
              <p className="type-small text-muted">
                {entities.data?.[0]?.vatNumber
                  ? t("console.onb.fees.vatSummaryRegistered", {
                      number: entities.data[0].vatNumber,
                    })
                  : t(`console.onb.fees.vatSummary.${vatStatus}`)}
              </p>
            ) : null}
            <Link className="type-small text-accent underline" to="/settings/invoicing">
              {t("console.onb.fees.entityEdit")}
            </Link>
          </div>
        ) : (
          <>
            <TextField
              value={legalName}
              onChange={(v) => {
                setLegalName(v);
                ctx.setAnswers(answers({ legalName: v }));
              }}
            >
              <Label>{t("console.onb.fees.legalName")}</Label>
              <Input autoComplete="organization" />
            </TextField>
            {registrable ? (
              <RadioGroup
                aria-label={t("console.onb.fees.vatStatus")}
                className="grid gap-2 sm:grid-cols-3"
                value={vatStatus}
                onChange={(v) => {
                  setVatStatus(v as VatStatus);
                  ctx.setAnswers(answers({ vatStatus: v }));
                }}
              >
                {VAT_STATUSES.map((s) => (
                  <RadioCard key={s} title={t(`console.onb.fees.vat.${s}`)} value={s} />
                ))}
              </RadioGroup>
            ) : null}
            {askNumber ? (
              <TextField
                isInvalid={showNumberError}
                value={taxNumber}
                onBlur={() => setTaxTouched(true)}
                onChange={(v) => {
                  setTaxNumber(v);
                  ctx.setAnswers(answers({ taxNumber: v }));
                }}
              >
                <Label>{t("console.onb.fees.taxNumber")}</Label>
                <Input dir="ltr" inputMode="text" />
                <Description>{t.dynamic(`console.onb.fees.vatFormat.${country}`, "")}</Description>
                <FieldError>{t("console.onb.fees.taxNumberInvalid")}</FieldError>
              </TextField>
            ) : null}
            {registrable && vatStatus !== "registered" ? (
              <Chip size="sm" variant="soft">
                {vatStatus === "exempt"
                  ? t("console.onb.fees.vatExempt")
                  : t("console.onb.fees.vatLater")}
              </Chip>
            ) : null}
          </>
        )}
      </section>

      <EnumCombobox
        description={t("console.onb.fees.prorationHint")}
        label={t("console.onb.fees.proration")}
        options={(["daily", "none", "next"] as const).map((k) => ({
          id: k,
          label: t(`console.onb.fees.proration.${k}`),
        }))}
        value={proration}
        onChange={(id) => {
          if (!id) return;
          setProration(id);
          ctx.setAnswers(answers({ proration: id }));
        }}
      />
      <Alert>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{t("console.onb.fees.plansLater")}</Alert.Description>
        </Alert.Content>
      </Alert>
    </StepShell>
  );
}

// --- sample data ------------------------------------------------------------------------------

function SampleStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const load = useLoadSampleData();
  const track = useTrack();
  const [size, setSize] = useState<SampleSize>(
    (str(ctx.answers, "size") as SampleSize | null) ?? "none",
  );
  return (
    <StepShell
      context={
        <ContextNote title={t("console.onb.sample.whyTitle")}>
          {t("console.onb.sample.note")}
        </ContextNote>
      }
      continueLabel={
        size === "none" ? t("console.onb.sample.startEmpty") : t("console.onb.sample.load")
      }
      illustration="pennant-win"
      skippable={false}
      subtitle={t("console.onb.sample.subtitle")}
      title={t("console.onb.sample.title")}
      onContinue={async () => {
        if (size !== "none") {
          const s = await load
            .mutateAsync({ size, idempotencyKey: ctx.writeKey(`sample:${size}`) })
            .catch((e: unknown) => {
              // Already loaded (a retried step): carry on.
              if (isApiError(e, "failed_precondition")) return null;
              throw new Error(errorText(e, t("console.onb.error")), { cause: e });
            });
          // Rows 20.3 / 20.14: the load is queued (`loading`) and finishes in the background.
          if (s?.status === "failed") throw new Error(t("console.onb.sample.failed"));
          track("onboarding_sample", { action: "load", size });
        }
        await ctx.complete({ size });
      }}
    >
      <RadioGroup
        aria-label={t("console.onb.sample.title")}
        className="grid gap-2"
        value={size}
        onChange={(v) => {
          setSize(v as SampleSize);
          ctx.setAnswers({ size: v });
        }}
      >
        {(["none", "minimal", "full"] as const).map((s) => (
          <RadioCard
            key={s}
            description={t(`console.onb.sample.${s}Hint`)}
            title={t(`console.onb.sample.${s}`)}
            value={s}
          />
        ))}
      </RadioGroup>
    </StepShell>
  );
}

/** Sample load after SLOW_MS still running: say so (the server fails a silent load itself). */
const SLOW_MS = 5 * 60_000;
const SAMPLE_STEPS = ["structure", "plan", "coach", "squads", "athletes", "sessions"] as const;

/**
 * The finish page's sample-data line, read from the load's background job (rows 20.3 / 20.14):
 * a real progress bar while it runs, "ready" when done, and the reason with a Retry when it
 * failed — never an endless spinner. Nothing shows when no sample was asked for.
 */
function SampleFinishStatus() {
  const { t } = useI18n();
  const sample = useSampleData();
  const load = useLoadSampleData();
  const loading = sample.data?.status === "loading";
  const jobs = useBackgroundJobs(loading);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return setSlow(false);
    const h = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(h);
  }, [loading]);
  const s = sample.data;
  if (!s || s.status === "none" || s.status === "removed") return null;
  if (loading) {
    const job = jobs.data?.items.find((j) => j.kind === "sample_data" && j.status === "running");
    const step = SAMPLE_STEPS.find((x) => x === job?.step) ?? null;
    return (
      <div className="space-y-1" role="status">
        {job ? (
          <JobProgress job={{ ...job, label: t("console.onb.finish.sampleLoading") }} />
        ) : (
          <ProgressBar isIndeterminate aria-label={t("console.onb.finish.sampleLoading")}>
            <Label className="type-small">{t("console.onb.finish.sampleLoading")}</Label>
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        )}
        {step ? (
          <p className="type-small text-muted">{t(`console.onb.finish.sampleStep.${step}`)}</p>
        ) : null}
        {slow ? (
          <p className="type-small text-muted">{t("console.onb.finish.sampleSlow")}</p>
        ) : null}
      </div>
    );
  }
  if (s.status === "failed")
    return (
      <div className="space-y-2" role="alert">
        <p className="type-small text-danger">{t("console.onb.finish.sampleFailed")}</p>
        {s.error ? <p className="type-small text-muted">{s.error}</p> : null}
        <Button
          isPending={load.isPending}
          size="sm"
          variant="secondary"
          onPress={() => load.mutate({ size: s.size ?? "minimal" })}
        >
          {t("console.onb.finish.sampleRetry")}
        </Button>
      </div>
    );
  return (
    <p className="type-small flex items-center gap-2" role="status">
      <Check aria-hidden className="size-4 text-success" />
      {t("console.onb.finish.sampleReady")}
    </p>
  );
}

// --- finish page (row 20.8) -------------------------------------------------------------------

function AcademyFinish({ j }: { j: UseJourney }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const run = j.run;
  const sample = useOnboardingSummary().data?.sample;
  // "Security — I'll do it later" completes the step but protects nothing: it is still to do.
  const steps = (
    ["security", "plan", "profile", "sports", "branding", "structure", "staff", "fees"] as const
  ).map((id) => ({
    id,
    ok:
      (run?.completed.includes(id) ?? false) &&
      !(id === "security" && run?.answers.security?.later === true),
  }));
  const ready = steps.filter((i) => i.ok);
  const todo = steps.filter((i) => !i.ok);
  return (
    <Celebration
      primary={{
        label: t("console.onb.celebrate.toDashboard"),
        onPress: () => void navigate("/?welcome=1", { replace: true }),
      }}
      subtitle={t("console.onb.academy.celebrateSubtitle")}
      title={t("console.onb.academy.celebrateTitle")}
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="onb-ready" className="space-y-2">
          <h2 className="text-sm font-semibold" id="onb-ready">
            {t("console.onb.finish.ready")}
          </h2>
          <ul className="grid grid-cols-2 gap-2">
            {ready.map((i) => (
              <li key={i.id} className="flex items-center gap-2">
                <Check aria-hidden className="size-4 text-success" />
                <span>
                  {t(`console.onb.step.${i.id}`)}
                  <span className="sr-only"> — {t("console.onb.stepDone")}</span>
                </span>
              </li>
            ))}
          </ul>
          {todo.length ? (
            <>
              <h3 className="type-small pt-2 font-semibold">{t("console.onb.finish.todo")}</h3>
              <ul className="grid grid-cols-2 gap-2">
                {todo.map((i) => (
                  <li key={i.id} className="flex items-center gap-2 text-muted">
                    <span
                      aria-hidden
                      className="inline-block size-4 rounded-full border border-separator"
                    />
                    <span>
                      {t(`console.onb.step.${i.id}`)}
                      <span className="sr-only"> — {t("console.onb.stepSkipped")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <SampleFinishStatus />
          <SampleSummary sample={sample} />
        </section>
        <section aria-labelledby="onb-next" className="space-y-2">
          <h2 className="text-sm font-semibold" id="onb-next">
            {t("console.onb.finish.next")}
          </h2>
          <ul className="space-y-2">
            <NextSteps sample={sample} />
            <AppQrCodes />
          </ul>
        </section>
      </div>
    </Celebration>
  );
}
