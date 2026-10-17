import type { Answers, FileRef } from "@academorix/api";
import { assistantLocale, isApiError } from "@academorix/api";
import {
  useLogoUrl,
  useAcademyPlan,
  useAdminSeasons,
  useAdminSports,
  useAdminStructure,
  useAiSettings,
  useAssistantRun,
  useBusinessEntities,
  useConnectStatus,
  useCreateBusinessEntity,
  useCreateSeason,
  useCreateStaffInvite,
  useLoadSampleData,
  useSaveSettingsValues,
  useSaveTeam,
  useSetSportEnabled,
  useSettingsValues,
  useStartConnectOnboarding,
  useUpsertBranch,
  type UseJourney,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { EMPTY_TENANT_THEME, validateTenantTheme } from "@academorix/theming";
import {
  ATHLETE_BANDS,
  BUSINESS_TYPES,
  defaultSeason,
  onboardingTax,
  ONBOARDING_PAYMENT_METHODS,
  SIGNUP_COUNTRIES,
  SIGNUP_COUNTRY_CURRENCY,
  SIGNUP_SPORTS,
  sport,
  STAFF_BANDS,
  STRUCTURE_DESCRIPTION_MAX,
  STRUCTURE_TEMPLATES,
  templateTeamName,
  templateTeams,
  type BusinessType,
  type SampleSize,
  type SignupCountry,
  type SportKey,
  type StructureDraft,
} from "@academorix/domain";
import { Check, CircleCheckFill, CreditCard, Plus, Sparkles, TrashBin } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useI18n } from "@/lib/i18n";
import { THEME_DEFS } from "@/lib/theme-defs";

import { BRAND_SWATCHES } from "./brand-swatches";
import { Celebration } from "./celebration";
import { BRANDING_SETTINGS_KEY, useSaveAcademyTheme } from "./integrations";
import { JourneyRunner, type StepContext, type StepDefinition } from "./journey-runner";
import { StepShell } from "./wizard-frame";

/*
 * /onboarding/academy — the academy's first run on the console (spec 045 Req 4, 7, 11, owner
 * brief 2026-10-04): profile → sports → branding → structure → staff → fees → sample data →
 * celebration, then the dashboard. Each step writes through the owner's API (tenancy settings,
 * sports, branches / season / teams, iam invites, commerce Connect, the business entity) with
 * one idempotency key per record (`ctx.writeKey`), so a retried step replays, never duplicates.
 * Every step can be skipped and the whole thing finished later from the dashboard.
 */

export function AcademyJourneyPage() {
  const { t } = useI18n();
  const steps: StepDefinition[] = [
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
    <JourneyRunner
      celebrate={(j) => <AcademyCelebration j={j} />}
      docTitle={t("console.onb.academy.docTitle")}
      journey="academy"
      steps={steps}
    />
  );
}

const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
const list = (a: Answers | null, k: string): string[] | null =>
  a && Array.isArray(a[k]) ? [...(a[k] as readonly string[])] : null;
const errorText = (e: unknown, fallback: string) => (isApiError(e) ? e.message : fallback);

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

// --- profile ----------------------------------------------------------------------------------

function ProfileStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const structure = useAdminStructure();
  const save = useSaveSettingsValues();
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

  const answers = (over: Record<string, string | null> = {}): Answers => ({
    name,
    businessType: type,
    country,
    athletes,
    staff,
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

// --- branding ---------------------------------------------------------------------------------

const HEX = /^#[0-9A-Fa-f]{6}$/;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** WCAG relative luminance contrast of white text on `hex`. */
function whiteContrast(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const l = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!;
  return 1.05 / (lum + 0.05);
}

function BrandingStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const profile = useSettingsValues(BRANDING_SETTINGS_KEY);
  const save = useSaveSettingsValues();
  const stored = typeof profile.data?.brandColor === "string" ? profile.data.brandColor : null;
  const [color, setColor] = useState(
    str(ctx.answers, "brandColor") ?? stored ?? BRAND_SWATCHES[0]!,
  );
  const valid = HEX.test(color);
  // The same check PATCH /tenancy/theme runs: a primary that reads as danger / warning is refused.
  const refused = valid
    ? validateTenantTheme(
        { ...EMPTY_TENANT_THEME, logo: { ...EMPTY_TENANT_THEME.logo }, primary: color },
        THEME_DEFS,
      ).filter((f) => f.severity === "error")
    : [];
  const contrast = valid ? whiteContrast(color) : 0;
  const academyName = useAdminStructure().data?.tenant.name ?? "";
  const saveTheme = useSaveAcademyTheme();
  const [logo, setLogo] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const logoUrl = useLogoUrl(logo?.id);

  function pick(c: string) {
    setColor(c);
    ctx.setAnswers({ brandColor: c });
  }

  return (
    <StepShell
      canContinue={valid && refused.length === 0 && !uploading}
      illustration="onboarding"
      subtitle={t("console.onb.branding.subtitle")}
      title={t("console.onb.branding.title")}
      onContinue={async () => {
        const brandColor = color.toUpperCase();
        await save.mutateAsync({
          key: BRANDING_SETTINGS_KEY,
          values: { brandColor },
          idempotencyKey: ctx.writeKey("brand"),
        });
        // The academy theme the console, app and emails render (spec 043).
        await saveTheme(
          (cur) => ({
            primary: brandColor,
            ...(logo ? { logo: { ...cur.logo, light: logo.id } } : {}),
          }),
          ctx.writeKey("theme"),
        );
        await ctx.complete({ brandColor, logo: logo?.id ?? null });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-3">
          <p className="text-sm font-medium">{t("console.onb.branding.colour")}</p>
          <div
            aria-label={t("console.onb.branding.colour")}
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
                onClick={() => pick(c)}
              />
            ))}
          </div>
          <TextField isInvalid={!valid} value={color} onChange={pick}>
            <Label>{t("console.onb.branding.hex")}</Label>
            <Input dir="ltr" placeholder="#0E7C66" />
            <FieldError>{t("console.onb.branding.hexInvalid")}</FieldError>
          </TextField>
          {refused.map((f) => (
            <p key={f.code} className="type-small text-danger" role="alert">
              {t.dynamic(`theming.finding.${f.code}`, f.code, {
                colour: f.expected ? t.dynamic(`theming.semantic.${f.expected}`, f.expected) : "",
                mode: "",
              })}
            </p>
          ))}
          {valid && refused.length === 0 && contrast < 4.5 ? (
            <p className="type-small text-warning" role="status">
              {t("console.onb.branding.contrast")}
            </p>
          ) : null}
          <div className="space-y-1">
            <FileDropzone
              accept={LOGO_TYPES}
              label={t("console.onb.branding.logo")}
              purpose="brand_logo"
              value={logo}
              onBusyChange={setUploading}
              onChange={setLogo}
            />
            <p className="type-small text-muted">{t("console.onb.branding.logoHint")}</p>
          </div>
        </div>
        {/* Live preview (043's renderer replaces this with the computed theme). */}
        <figure aria-label={t("console.onb.branding.preview")} className="space-y-2">
          <figcaption className="text-sm font-medium">
            {t("console.onb.branding.preview")}
          </figcaption>
          <div className="overflow-hidden rounded-lg border border-separator bg-surface">
            <div
              className="flex items-center gap-2 px-3 py-2"
              style={valid ? { backgroundColor: color } : undefined}
            >
              {logoUrl ? (
                <img
                  alt=""
                  className="size-5 rounded-sm bg-white/90 object-contain"
                  src={logoUrl}
                />
              ) : (
                <span className="size-5 rounded-full bg-white/90" />
              )}
              <span
                className={clsx(
                  "truncate text-sm font-semibold",
                  contrast >= 4.5 ? "text-white" : "text-black",
                )}
              >
                {academyName || t("console.onb.branding.yourAcademy")}
              </span>
            </div>
            <div className="space-y-2 p-3">
              <div className="h-2 w-3/4 rounded-full bg-surface-secondary" />
              <div className="h-2 w-1/2 rounded-full bg-surface-secondary" />
              <span
                className="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={valid ? { backgroundColor: `${color}22`, color } : undefined}
              >
                {t("console.onb.branding.chip")}
              </span>
            </div>
          </div>
          <p className="type-caption text-muted">{t("console.onb.branding.previewHint")}</p>
        </figure>
      </div>
    </StepShell>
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
  const seasons = useAdminSeasons();
  const sports = useAdminSports();
  const plan = useAcademyPlan();
  const upsertBranch = useUpsertBranch();
  const createSeason = useCreateSeason();
  const saveTeam = useSaveTeam();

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
  const [seasonName, setSeasonName] = useState(str(a, "seasonName") ?? season0.name);
  const [ages, setAges] = useState<Record<string, string[]>>(() => {
    const raw = str(a, "ages");
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  });
  const agesFor = (s: SportKey) => ages[s] ?? [...STRUCTURE_TEMPLATES[s].defaults];
  const teams = templateTeams(enabledSports.map((s) => ({ sport: s, ageGroups: agesFor(s) })));
  const overLimit = maxBranches !== null && branches.length > maxBranches;

  const answers = (
    over: Partial<{ branches: string[]; seasonName: string; ages: Record<string, string[]> }>,
  ): Answers => ({
    branches: over.branches ?? branches,
    seasonName: over.seasonName ?? seasonName,
    ages: JSON.stringify(over.ages ?? ages),
  });

  function setBranch(i: number, v: string) {
    const next = branches.map((b, j) => (j === i ? v : b));
    setBranches(next);
    ctx.setAnswers(answers({ branches: next }));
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
    const nextSeason = d.seasonName ?? seasonName;
    const nextAges = d.sports.length
      ? Object.fromEntries(
          enabledSports.map((s) => [s, d.sports.find((x) => x.sport === s)?.ageGroups ?? []]),
        )
      : ages;
    setBranches(nextBranches);
    setSeasonName(nextSeason);
    setAges(nextAges);
    ctx.setAnswers(answers({ branches: nextBranches, seasonName: nextSeason, ages: nextAges }));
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
    const names = branches
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, maxBranches ?? undefined);
    const scopes: string[] = [];
    for (const [i, name] of names.entries()) {
      const existing = org.branches.find((b, j) => (i === 0 ? j === 0 : b.branch.name === name));
      if (existing) {
        if (existing.branch.name !== name)
          await upsertBranch.mutateAsync({
            scopeId: existing.branch.scopeId,
            organizationScopeId: existing.branch.organizationScopeId,
            regionId: existing.branch.regionId,
            name,
            address: existing.branch.address,
            city: existing.branch.city,
            sports: enabledSports,
            capacity: existing.branch.capacity,
            facilities: existing.branch.facilities,
            idempotencyKey: ctx.writeKey(`branch:${i}:${name}`),
          });
        scopes.push(existing.branch.scopeId);
        continue;
      }
      const b = await upsertBranch.mutateAsync({
        organizationScopeId: org.organization.scopeId,
        regionId: region.id,
        name,
        address: "",
        city: "",
        sports: enabledSports,
        capacity: null,
        facilities: [],
        idempotencyKey: ctx.writeKey(`branch:${i}:${name}`),
      });
      scopes.push(b.scopeId);
    }
    // One season: reuse a current one, else create the school year.
    const live = (seasons.data?.seasons ?? []).find(
      (s) =>
        s.season.organizationScopeId === org.organization.scopeId &&
        s.season.status !== "archived" &&
        s.season.status !== "closed",
    );
    const seasonId =
      live?.season.id ??
      (
        await createSeason.mutateAsync({
          organizationScopeId: org.organization.scopeId,
          name: seasonName.trim() || season0.name,
          startsOn: season0.startsOn,
          endsOn: season0.endsOn,
          ageCutoff: `${season0.startsOn.slice(0, 4)}-12-31`,
          idempotencyKey: ctx.writeKey("season"),
        })
      ).id;
    // Teams from the template on the first branch, skipping names that already exist.
    const have = new Set(org.branches.flatMap((b) => b.teams.map((x) => x.team.name)));
    const branchScopeId = scopes[0];
    if (branchScopeId)
      for (const tm of teams) {
        const name = templateTeamName(
          t.dynamic(`console.signup.sport.${tm.sport}`, sport(tm.sport).name),
          tm.ageGroup,
        );
        if (have.has(name)) continue;
        await saveTeam.mutateAsync({
          branchScopeId: branchScopeId as never,
          seasonId,
          name,
          sportKey: tm.sport,
          ageGroup: tm.ageGroup,
          level: "development",
          capacity: STRUCTURE_TEMPLATES[tm.sport].capacity,
          coaches: [],
          idempotencyKey: ctx.writeKey(`team:${tm.sport}:${tm.ageGroup}`),
        });
      }
    await ctx.complete({ ...answers({}), teams: teams.length, branchCount: names.length });
  }

  return (
    <StepShell
      canContinue={tab === "manual" && branches.some((b) => b.trim())}
      illustration="empty-schedule"
      subtitle={t("console.onb.structure.subtitle")}
      title={t("console.onb.structure.title")}
      onContinue={async () => {
        try {
          await apply();
        } catch (e) {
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
                <li key={i} className="flex items-end gap-2">
                  <TextField className="flex-1" value={b} onChange={(v) => setBranch(i, v)}>
                    <Label className="sr-only">
                      {t("console.onb.structure.branchName", { n: i + 1 })}
                    </Label>
                    <Input />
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
                        setBranches(next);
                        ctx.setAnswers(answers({ branches: next }));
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
                  setBranches(next);
                  ctx.setAnswers(answers({ branches: next }));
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
                <div key={s} className="space-y-2 rounded-lg border border-separator p-3">
                  <p className="font-semibold">
                    {t.dynamic(`console.signup.sport.${s}`, sport(s).name)}
                  </p>
                  <div
                    aria-label={t("console.onb.structure.ageGroups", { sport: sport(s).name })}
                    className="flex flex-wrap gap-2"
                    role="group"
                  >
                    {STRUCTURE_TEMPLATES[s].ageGroups.map((g) => {
                      const on = agesFor(s).includes(g);
                      return (
                        <button
                          key={g}
                          aria-pressed={on}
                          className={clsx(
                            "inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus",
                            on
                              ? "border-accent bg-accent-soft font-semibold"
                              : "border-separator text-muted hover:text-foreground",
                          )}
                          type="button"
                          onClick={() => toggleAge(s, g)}
                        >
                          {on ? <Check aria-hidden className="size-3" /> : null}
                          <span dir="ltr">{g}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
            <p className="type-small text-muted" role="status">
              {t("console.onb.structure.preview", {
                teams: teams.length,
                branch: branches[0] ?? "",
              })}
            </p>
          </section>
        </>
      ) : null}
    </StepShell>
  );
}

// --- staff ------------------------------------------------------------------------------------

type InviteRow = { name: string; email: string; role: "coach" | "head_coach" | "front_desk" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function StaffStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const structure = useAdminStructure();
  const invite = useCreateStaffInvite();
  const teamIds = useMemo(
    () =>
      (structure.data?.organizations ?? []).flatMap((o) =>
        o.branches.flatMap((b) => b.teams.map((x) => x.team.id)),
      ),
    [structure.data],
  );
  const [rows, setRows] = useState<InviteRow[]>(() => {
    const raw = str(ctx.answers, "rows");
    return raw ? (JSON.parse(raw) as InviteRow[]) : [{ name: "", email: "", role: "coach" }];
  });
  const [sent, setSent] = useState<Set<number>>(new Set());
  const filled = rows.filter((r) => r.email.trim() || r.name.trim());
  const rowError = (r: InviteRow) =>
    !r.name.trim()
      ? t("console.onb.staff.nameRequired")
      : !EMAIL.test(r.email.trim())
        ? t("console.onb.staff.emailInvalid")
        : r.role !== "front_desk" && teamIds.length === 0
          ? t("console.onb.staff.needsTeam")
          : null;
  const invalid = filled.some((r) => rowError(r));

  function update(i: number, patch: Partial<InviteRow>) {
    const next = rows.map((r, j) => (j === i ? { ...r, ...patch } : r));
    setRows(next);
    ctx.setAnswers({ rows: JSON.stringify(next) });
  }

  return (
    <StepShell
      canContinue={!invalid}
      continueLabel={
        filled.length
          ? t("console.onb.staff.send", { n: filled.length })
          : t("console.onb.continue")
      }
      illustration="attendance"
      subtitle={t("console.onb.staff.subtitle")}
      title={t("console.onb.staff.title")}
      onContinue={async () => {
        for (const [i, r] of rows.entries()) {
          if (!(r.email.trim() || r.name.trim()) || sent.has(i)) continue;
          try {
            await invite.mutateAsync({
              name: r.name.trim(),
              email: r.email.trim().toLowerCase(),
              role: r.role,
              ...(r.role === "front_desk" ? {} : { teamIds }),
              idempotencyKey: ctx.writeKey(`invite:${r.email.trim().toLowerCase()}`),
            });
            setSent((s) => new Set(s).add(i));
          } catch (e) {
            throw new Error(`${r.email}: ${errorText(e, t("console.onb.error"))}`, { cause: e });
          }
        }
        // The invitees' names and emails stay in iam; the run keeps only the count.
        await ctx.complete({ invited: filled.length });
      }}
    >
      <ul className="space-y-3">
        {rows.map((r, i) => {
          const err = r.email.trim() || r.name.trim() ? rowError(r) : null;
          return (
            <li
              key={i}
              className="grid gap-2 rounded-lg border border-separator p-3 sm:grid-cols-[1fr_1.3fr_180px_auto] sm:items-end"
            >
              <TextField value={r.name} onChange={(v) => update(i, { name: v })}>
                <Label>{t("console.onb.staff.name")}</Label>
                <Input autoComplete="off" />
              </TextField>
              <TextField
                isInvalid={Boolean(err && r.email && !EMAIL.test(r.email.trim()))}
                type="email"
                value={r.email}
                onChange={(v) => update(i, { email: v })}
              >
                <Label>{t("console.onb.staff.email")}</Label>
                <Input autoComplete="off" dir="ltr" />
              </TextField>
              <EnumCombobox
                label={t("console.onb.staff.role")}
                options={(["coach", "head_coach", "front_desk"] as const).map((k) => ({
                  id: k,
                  label: t(`console.onb.staff.role.${k}`),
                }))}
                value={r.role}
                onChange={(id) => id && update(i, { role: id as InviteRow["role"] })}
              />
              <div className="flex items-center gap-1">
                {sent.has(i) ? (
                  <CircleCheckFill
                    aria-label={t("console.onb.staff.sent")}
                    className="size-5 text-success"
                  />
                ) : rows.length > 1 ? (
                  <Button
                    isIconOnly
                    aria-label={t("console.onb.staff.remove")}
                    variant="ghost"
                    onPress={() => {
                      const next = rows.filter((_, j) => j !== i);
                      setRows(next);
                      ctx.setAnswers({ rows: JSON.stringify(next) });
                    }}
                  >
                    <TrashBin aria-hidden className="size-4" />
                  </Button>
                ) : null}
              </div>
              {err ? <p className="type-small text-danger sm:col-span-4">{err}</p> : null}
            </li>
          );
        })}
      </ul>
      <Button
        isDisabled={rows.length >= 8}
        size="sm"
        variant="secondary"
        onPress={() => {
          const next = [...rows, { name: "", email: "", role: "coach" as const }];
          setRows(next);
          ctx.setAnswers({ rows: JSON.stringify(next) });
        }}
      >
        <Plus aria-hidden className="size-4" />
        {t("console.onb.staff.add")}
      </Button>
      <p className="type-caption text-muted">{t("console.onb.staff.hint")}</p>
    </StepShell>
  );
}

// --- fees -------------------------------------------------------------------------------------

function FeesStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const run = ctx.journey.run;
  const structure = useAdminStructure();
  const entities = useBusinessEntities();
  const createEntity = useCreateBusinessEntity();
  const save = useSaveSettingsValues();
  const startConnect = useStartConnectOnboarding();
  const country =
    (run?.answers.profile?.country as SignupCountry | undefined) ??
    CURRENCY_COUNTRY[structure.data?.tenant.reportingCurrency ?? ""] ??
    "AE";
  const tax = onboardingTax(country);
  const a = ctx.answers;
  const [methods, setMethods] = useState<string[]>(list(a, "methods") ?? ["card", "cash"]);
  const [offline, setOffline] = useState(a?.offline === true);
  const [legalName, setLegalName] = useState(
    str(a, "legalName") ?? structure.data?.tenant.name ?? "",
  );
  const [taxNumber, setTaxNumber] = useState(str(a, "taxNumber") ?? "");
  const [proration, setProration] = useState(str(a, "proration") ?? "daily");
  const wantsCard = methods.includes("card") && !offline;
  const connect = useConnectStatus(wantsCard);
  const hasEntity = (entities.data ?? []).length > 0;

  const answers = (over: Record<string, unknown> = {}): Answers =>
    ({ methods, offline, legalName, taxNumber, proration, country, ...over }) as Answers;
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

  const offlineMethods = offline
    ? methods.filter((m) => m !== "card" && m !== "apple_pay")
    : methods;
  const taxOk =
    !tax.taxNumberRequired || hasEntity || taxNumber.trim().length > 0 || !legalName.trim();

  return (
    <StepShell
      canContinue={offlineMethods.length > 0 && taxOk}
      illustration="payment"
      subtitle={t("console.onb.fees.subtitle")}
      title={t("console.onb.fees.title")}
      onContinue={async () => {
        await save.mutateAsync({
          key: "tenant:payments",
          values: {
            methods: offlineMethods.length ? offlineMethods : ["cash"],
            collectOffline: offline,
          },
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
            vatNumber: taxNumber.trim() || null,
            crNumber: null,
            address: "",
            idempotencyKey: ctx.writeKey("entity"),
          });
        await ctx.complete(answers({ methods: offlineMethods }));
      }}
    >
      <section aria-labelledby="onb-methods" className="space-y-3">
        <h2 className="text-sm font-medium" id="onb-methods">
          {t("console.onb.fees.methods")}
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {ONBOARDING_PAYMENT_METHODS.map((m) => {
            const online = m === "card" || m === "apple_pay";
            return (
              <Checkbox
                key={m}
                className="rounded-lg border border-separator p-3"
                isDisabled={offline && online}
                isSelected={methods.includes(m) && !(offline && online)}
                onChange={(on) => toggleMethod(m, on)}
              >
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Checkbox.Content>
                  <Label>{t(`console.onb.fees.method.${m}`)}</Label>
                </Checkbox.Content>
              </Checkbox>
            );
          })}
        </div>
        <Switch
          className="flex-row items-start gap-3"
          isSelected={offline}
          onChange={(on) => {
            setOffline(on);
            ctx.setAnswers(answers({ offline: on }));
          }}
        >
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content className="flex flex-col gap-0.5">
            <Label>{t("console.onb.fees.offline")}</Label>
            <p className="type-caption text-muted">{t("console.onb.fees.offlineHint")}</p>
          </Switch.Content>
        </Switch>
      </section>

      {wantsCard ? (
        <section
          aria-labelledby="onb-connect"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-separator p-3"
        >
          <CreditCard aria-hidden className="size-5 text-accent" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold" id="onb-connect">
              {t("console.onb.fees.connect")}
            </h2>
            <p className="type-small text-muted">
              {connect.data?.state === "active"
                ? t("console.onb.fees.connectActive")
                : connect.data?.state === "onboarding" || connect.data?.state === "restricted"
                  ? t("console.onb.fees.connectInProgress", {
                      due: connect.data.currentlyDue.length,
                    })
                  : t("console.onb.fees.connectHint")}
            </p>
            {connectError ? (
              <p className="type-small text-danger" role="alert">
                {connectError}
              </p>
            ) : null}
          </div>
          {connect.data?.state === "active" ? (
            <Chip color="success" size="sm" variant="soft">
              {t("console.onb.fees.connected")}
            </Chip>
          ) : (
            <Button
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
        </section>
      ) : null}

      <section aria-labelledby="onb-tax" className="space-y-3">
        <h2 className="text-sm font-medium" id="onb-tax">
          {t("console.onb.fees.tax")}
        </h2>
        <p className="type-small text-muted">
          {tax.rateBps > 0
            ? t("console.onb.fees.taxRate", {
                rate: tax.rateBps / 100,
                country: t.dynamic(`console.signup.country.${country}`, country),
              })
            : t("console.onb.fees.taxNone", {
                country: t.dynamic(`console.signup.country.${country}`, country),
              })}
          {tax.zatca ? ` ${t("console.onb.fees.zatca")}` : ""}
        </p>
        {hasEntity ? (
          <p className="type-small flex items-center gap-1.5">
            <Check aria-hidden className="size-4 text-success" />
            {t("console.onb.fees.entityExists", { name: entities.data?.[0]?.legalName ?? "" })}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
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
            <TextField
              isInvalid={!taxOk}
              value={taxNumber}
              onChange={(v) => {
                setTaxNumber(v);
                ctx.setAnswers(answers({ taxNumber: v }));
              }}
            >
              <Label>{t("console.onb.fees.taxNumber")}</Label>
              <Input dir="ltr" />
              <FieldError>{t("console.onb.fees.taxNumberRequired")}</FieldError>
            </TextField>
          </div>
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
      <p className="type-caption text-muted">{t("console.onb.fees.plansLater")}</p>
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
          <Radio
            key={s}
            className="mt-0! w-full flex-row items-start gap-3 rounded-lg border border-separator p-4 data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft/40"
            value={s}
          >
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Radio.Content className="min-w-0 flex-1">
              <Label className="font-semibold">{t(`console.onb.sample.${s}`)}</Label>
              <p className="type-small text-muted">{t(`console.onb.sample.${s}Hint`)}</p>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      <p className="type-caption text-muted">{t("console.onb.sample.note")}</p>
    </StepShell>
  );
}

// --- celebration ------------------------------------------------------------------------------

function AcademyCelebration({ j }: { j: UseJourney }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const run = j.run;
  const items = (
    ["profile", "sports", "branding", "structure", "staff", "fees", "sample"] as const
  ).map((id) => ({ id, ok: run?.completed.includes(id) ?? false }));
  return (
    <Celebration
      primary={{
        label: t("console.onb.celebrate.toDashboard"),
        onPress: () => void navigate("/?welcome=1", { replace: true }),
      }}
      secondary={{
        label: t("console.onb.academy.personalNext"),
        onPress: () => void navigate("/onboarding/personal", { replace: true }),
      }}
      subtitle={t("console.onb.academy.celebrateSubtitle")}
      title={t("console.onb.academy.celebrateTitle")}
    >
      <ul className="grid grid-cols-2 gap-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            {i.ok ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : (
              <span
                aria-hidden
                className="inline-block size-4 rounded-full border border-separator"
              />
            )}
            <span className={clsx(!i.ok && "text-muted")}>
              {t(`console.onb.step.${i.id}`)}
              <span className="sr-only">
                {" "}
                — {i.ok ? t("console.onb.stepDone") : t("console.onb.stepSkipped")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Celebration>
  );
}
