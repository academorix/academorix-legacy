import type { Answers } from "@academorix/api";
import { assistantLocale, isApiError } from "@academorix/api";
import {
  useAcademyPlan,
  useAdminSeasons,
  useAdminSports,
  useAdminStructure,
  useAiSettings,
  useApplyOnboardingStructure,
  useAssistantRun,
} from "@academorix/api/react";
import {
  branchAllowance,
  cityByName,
  citiesOf,
  defaultStructure,
  seasonFromRange,
  SIGNUP_COUNTRY_CURRENCY,
  sport,
  STRUCTURE_DESCRIPTION_MAX,
  STRUCTURE_TEMPLATES,
  templateTeamName,
  templateTeams,
  type CityLocale,
  type SeasonRangeProblem,
  type SignupCountry,
  type SportKey,
  type StructureDraft,
} from "@academorix/domain";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { parseDate } from "@internationalized/date";
import {
  Button,
  Chip,
  DateField,
  DateRangePicker,
  Description,
  FieldError,
  Input,
  Label,
  ProgressBar,
  RangeCalendar,
  TextArea,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { AiMark } from "@/components/platform/ai-mark";
import { InlineHelp } from "@/components/platform/inline-help";
import { useI18n } from "@/components/i18n/i18n";

import { branchRows, payloadDigest } from "./branch-rows";
import { initiallyOpen } from "./sport-open";
import { SportTeamsRow } from "./sport-teams-row";
import type { StepContext } from "./journey-runner";
import { ContextNote, StepShell } from "./wizard-frame";
import { academyToday } from "../dashboard/datetime";

/*
 * The structure step (map 3.2, M15 M6 T6 M5 M7): three settled rows, each editable on demand.
 *   1. Main branch: named after the academy, in the capital of its country ("Main" chip, Edit).
 *   2. Allowance: "1 of 2 branches on Pro" with a meter; "Add another branch" is a secondary and
 *      at the limit says why in words. Rows over the limit are refused in words, never dropped.
 *   3. Season: a name and a date range (HeroUI DateRangePicker), checked by `seasonFromRange`; a
 *      season that is already running is shown read-only.
 *   4. Teams: nothing ticked; "Use suggested" is one click per sport.
 * A footnote says what Continue creates. With the academy's AI on, "Describe your academy instead"
 * opens the describe panel in place; Continue is there from the start. It makes the same one
 * `applyOnboardingStructure` call as before.
 */

const OTHER = "__other";
const CITY_MAX = 80;

const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
const list = (a: Answers | null, k: string): string[] | null =>
  a && Array.isArray(a[k]) ? [...(a[k] as readonly string[])] : null;
const errorText = (e: unknown, fallback: string) => (isApiError(e) ? e.message : fallback);

/** An error whose words are already for the person (shown as is); anything else gets the generic line. */
const problem = (message: string) => Object.assign(new Error(message), { name: "StepProblem" });

const CURRENCY_COUNTRY = Object.fromEntries(
  Object.entries(SIGNUP_COUNTRY_CURRENCY).map(([c, cur]) => [cur, c]),
) as Record<string, SignupCountry>;

/** The language the city list is shown in (the three the list carries; anything else English). */
const cityLocaleOf = (locale: string): CityLocale =>
  locale === "ar" || locale === "ru" ? locale : "en";

/** A stored `YYYY-MM-DD` shown in the person's language, never as raw ISO. */
function formatDay(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(`${iso}T00:00:00Z`),
    );
  } catch {
    return iso;
  }
}

interface Row {
  name: string;
  city: string;
  /** The city is typed by hand ("Other"), not picked from the list. */
  other: boolean;
}

/** One branch's city: a searchable list of the country's cities plus "Other" with free text. */
function CityField({
  country,
  locale,
  value,
  other,
  label,
  error,
  onChange,
}: {
  country: string;
  locale: string;
  value: string;
  other: boolean;
  label: string;
  error: string | null;
  onChange: (next: { city: string; other: boolean }) => void;
}) {
  const { t } = useI18n();
  const cl = cityLocaleOf(locale);
  const cities = useMemo(() => citiesOf(country, cl), [country, cl]);
  // A country with no list goes straight to the free text.
  const typed = other || cities.length === 0;
  const selected = typed
    ? cities.length
      ? OTHER
      : null
    : (cityByName(country, value)?.en ?? null);
  return (
    <div className="space-y-2">
      {cities.length ? (
        <EnumCombobox
          errorMessage={typed ? undefined : (error ?? undefined)}
          label={label}
          options={[
            ...cities.map((c) => ({ id: c.en, label: c.names[cl] })),
            { id: OTHER, label: t("console.onb.structure.cityOther") },
          ]}
          value={selected}
          onChange={(id) => {
            if (id === OTHER) onChange({ city: other ? value : "", other: true });
            else onChange({ city: id ?? "", other: false });
          }}
        />
      ) : null}
      {typed ? (
        <TextField
          fullWidth
          isInvalid={Boolean(error)}
          value={value}
          onChange={(v) => onChange({ city: v, other: true })}
        >
          <Label>{cities.length ? t("console.onb.structure.cityOtherLabel") : label}</Label>
          <Input autoComplete="address-level2" maxLength={CITY_MAX} />
          <FieldError>{error}</FieldError>
        </TextField>
      ) : null}
    </div>
  );
}

export function StructureStep({ ctx }: { ctx: StepContext }) {
  const { t, locale } = useI18n();
  const cl = cityLocaleOf(locale);
  const structure = useAdminStructure();
  const seasonsQuery = useAdminSeasons();
  const aiSettings = useAiSettings();
  const describe = useAssistantRun();
  const sports = useAdminSports();
  const plan = useAcademyPlan();
  const applyStructure = useApplyOnboardingStructure();
  const aiOn = !!aiSettings.data?.enabled;
  const [describeOpen, setDescribeOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [drafted, setDrafted] = useState<"ok" | "failed" | null>(null);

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

  const a = ctx.answers;
  const profile = ctx.journey.run?.answers.profile;
  const academyName =
    (typeof profile?.name === "string" ? profile.name : null) ?? structure.data?.tenant.name ?? "";
  const country: string =
    (typeof profile?.country === "string" ? profile.country : null) ??
    CURRENCY_COUNTRY[structure.data?.tenant.reportingCurrency ?? ""] ??
    "AE";
  const [today] = useState(() => new Date());
  const defaults = useMemo(
    () => defaultStructure({ academyName, country, today }),
    [academyName, country, today],
  );

  /** The rows the step starts from: saved answers, else the main branch as the server has it, else the defaults. */
  const asRow = (name: string, city: string): Row => ({
    name,
    city,
    other: city.trim() !== "" && !cityByName(country, city),
  });
  function savedRows(): Row[] | null {
    const savedNames = list(a, "branches");
    const savedCities = list(a, "cities");
    return savedNames?.length ? savedNames.map((n, i) => asRow(n, savedCities?.[i] ?? "")) : null;
  }
  function startRows(): Row[] {
    // Sign-up used to name the first branch "Main branch": that placeholder gives way to the academy's name.
    const existing =
      mainBranch && mainBranch.name.trim() !== "Main branch" ? mainBranch.name : null;
    return [asRow(existing ?? defaults.branchName, mainBranch?.city || (defaults.city ?? ""))];
  }
  // Until the person edits, the rows follow what the server and the defaults say (the structure may
  // load after the step opens); their saved answers, once there, are never replaced.
  const [edited, setEdited] = useState<Row[] | null>(() => savedRows());
  const rows = edited ?? startRows();
  const setRows = setEdited;
  // A main branch with no name or city opens in its edit view (see `settled` below).
  const [editMain, setEditMain] = useState(false);
  const [cityMissing, setCityMissing] = useState<number[]>([]);

  const seasons = useMemo(
    () =>
      (seasonsQuery.data?.seasons ?? [])
        .map((r) => r.season)
        .filter((s) => !org || s.organizationScopeId === org.organization.scopeId),
    [seasonsQuery.data, org],
  );
  const live = seasons.find((s) => s.status !== "archived" && s.status !== "closed") ?? null;
  const [seasonName, setSeasonName] = useState(str(a, "seasonName") ?? defaults.season.name);
  const [seasonStart, setSeasonStart] = useState(str(a, "seasonStart") ?? defaults.season.startsOn);
  const [seasonEnd, setSeasonEnd] = useState(str(a, "seasonEnd") ?? defaults.season.endsOn);
  const [editSeason, setEditSeason] = useState(false);
  const seasonCheck = live
    ? null
    : seasonFromRange(
        seasonName,
        seasonStart,
        seasonEnd,
        seasons.map((s) => ({
          name: s.name,
          startsOn: s.startsOn,
          endsOn: s.endsOn,
          archived: s.status === "archived",
        })),
      );
  const seasonProblem: SeasonRangeProblem | null =
    seasonCheck && !seasonCheck.ok ? seasonCheck.problem : null;

  const [ages, setAges] = useState<Record<string, string[]>>(() => {
    const raw = str(a, "ages");
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  });
  const agesFor = (s: SportKey) => ages[s] ?? [];
  const teams = templateTeams(enabledSports.map((s) => ({ sport: s, ageGroups: agesFor(s) })));
  const [showTemplates, setShowTemplates] = useState(() =>
    Object.values(ages).some((g) => g.length > 0),
  );
  const [openSports, setOpenSports] = useState<Record<string, boolean>>({});
  const defaultOpen = initiallyOpen(enabledSports);

  const allowance = branchAllowance(rows, maxBranches);
  const noRoom = maxBranches !== null && rows.length >= maxBranches;

  const remember = (
    over: { rows?: Row[]; ages?: Record<string, string[]> } & Partial<{
      seasonName: string;
      seasonStart: string;
      seasonEnd: string;
    }>,
  ): Answers => {
    const r = over.rows ?? rows;
    const next: Answers = {
      branches: r.map((x) => x.name),
      cities: r.map((x) => x.city),
      seasonName: over.seasonName ?? seasonName,
      seasonStart: over.seasonStart ?? seasonStart,
      seasonEnd: over.seasonEnd ?? seasonEnd,
      ages: JSON.stringify(over.ages ?? ages),
    };
    ctx.setAnswers(next);
    return next;
  };

  function changeRows(next: Row[]) {
    setRows(next);
    remember({ rows: next });
  }
  const patchRow = (i: number, p: Partial<Row>) => {
    setCityMissing((m) => m.filter((j) => j !== i));
    changeRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  };

  function changeAges(s: SportKey, next: string[]) {
    const all = { ...ages, [s]: next };
    setAges(all);
    remember({ ages: all });
  }
  function toggleAge(s: SportKey, g: string) {
    const cur = agesFor(s);
    changeAges(s, cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]);
  }

  /** Prefill from a draft: it becomes the editable rows; nothing is created yet. Rows are never cut. */
  function prefill(d: StructureDraft) {
    const names = d.branches.length ? d.branches : rows.map((r) => r.name);
    const first = rows[0]?.city ?? "";
    const nextRows = names.map((name, i): Row => {
      const keep = rows[i];
      return { name, city: keep?.city ?? first, other: keep?.other ?? false };
    });
    const nextSeason = d.seasonName ?? seasonName;
    const nextAges = d.sports.length
      ? Object.fromEntries(
          enabledSports.map((s) => [s, d.sports.find((x) => x.sport === s)?.ageGroups ?? []]),
        )
      : ages;
    setRows(nextRows);
    setSeasonName(nextSeason);
    setAges(nextAges);
    if (Object.values(nextAges).some((g) => g.length)) setShowTemplates(true);
    remember({ rows: nextRows, seasonName: nextSeason, ages: nextAges });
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
      if (r.structure) setDescribeOpen(false);
    } catch {
      setDrafted("failed");
    }
  }

  async function apply() {
    if (!org || !region) throw problem(t("console.onb.structure.notReady"));
    const names = rows.map((r) => r.name);
    const cities = rows.map((r) => r.city);
    const { rows: named, missing, over } = branchRows(names, cities, maxBranches);
    setCityMissing(missing);
    if (missing.length) throw problem(t("console.onb.structure.cityRequired"));
    if (over > 0)
      throw problem(
        t("console.onb.structure.overLimit", {
          plan: plan.data?.name ?? "",
          max: maxBranches ?? 0,
          used: named.length,
          over,
        }),
      );
    const season = live
      ? {
          name: live.name,
          startsOn: live.startsOn,
          endsOn: live.endsOn,
          ageCutoff: `${live.startsOn.slice(0, 4)}-12-31`,
        }
      : seasonCheck?.ok
        ? seasonCheck.season
        : null;
    if (!season)
      throw problem(
        t.dynamic(`console.onb.structure.season.problem.${seasonProblem ?? "bad_date"}`, ""),
      );
    // One request: the server checks everything first, then writes branches, the school year and
    // the teams, reusing what exists (the first row is the existing main branch).
    const body = {
      organizationScopeId: org.organization.scopeId,
      regionId: region.id,
      sports: enabledSports,
      branches: named.map(({ name, city }, i) => {
        const existing = org.branches.find((b, j) => (i === 0 ? j === 0 : b.branch.name === name));
        return { ...(existing ? { scopeId: existing.branch.scopeId } : {}), name, city };
      }),
      season,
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
      ...remember({}),
      teams: r.teamsCreated + r.teamsSkipped,
      branchCount: named.length,
    });
  }

  const cityLabel = (r: Row) =>
    r.other ? r.city : (cityByName(country, r.city)?.names[cl] ?? r.city);
  const named = rows.filter((r) => r.name.trim()).length;
  const planName = plan.data?.name ?? "";

  const seasonView = live ? (
    <div className="space-y-1">
      <p className="type-small font-medium">
        {t("console.onb.structure.seasonSummary", {
          name: live.name,
          start: formatDay(live.startsOn, locale),
          end: formatDay(live.endsOn, locale),
        })}
      </p>
      <p className="type-caption text-muted">{t("console.onb.structure.seasonLiveNote")}</p>
    </div>
  ) : editSeason || seasonProblem ? (
    <div className="space-y-3">
      <TextField
        fullWidth
        isInvalid={seasonProblem === "name_required" || seasonProblem === "name_too_long"}
        value={seasonName}
        onChange={(v) => {
          setSeasonName(v);
          remember({ seasonName: v });
        }}
      >
        <Label>{t("console.onb.structure.seasonName")}</Label>
        <Input maxLength={40} />
      </TextField>
      <DateRangePicker
        className="w-full"
        value={
          seasonStart && seasonEnd
            ? { start: safeDate(seasonStart), end: safeDate(seasonEnd) }
            : null
        }
        onChange={(v) => {
          if (!v) return;
          const start = v.start.toString();
          const end = v.end.toString();
          setSeasonStart(start);
          setSeasonEnd(end);
          remember({ seasonStart: start, seasonEnd: end });
        }}
      >
        <Label>{t("console.onb.structure.seasonDates")}</Label>
        <DateField.Group fullWidth>
          <DateField.Input slot="start">
            {(segment) => <DateField.Segment segment={segment} />}
          </DateField.Input>
          <DateRangePicker.RangeSeparator />
          <DateField.Input slot="end">
            {(segment) => <DateField.Segment segment={segment} />}
          </DateField.Input>
          <DateField.Suffix>
            <DateRangePicker.Trigger>
              <DateRangePicker.TriggerIndicator />
            </DateRangePicker.Trigger>
          </DateField.Suffix>
        </DateField.Group>
        <DateRangePicker.Popover>
          <RangeCalendar aria-label={t("console.onb.structure.seasonDates")}>
            <RangeCalendar.Header>
              <RangeCalendar.NavButton slot="previous" />
              <RangeCalendar.Heading />
              <RangeCalendar.NavButton slot="next" />
            </RangeCalendar.Header>
            <RangeCalendar.Grid>
              <RangeCalendar.GridHeader>
                {(day) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>}
              </RangeCalendar.GridHeader>
              <RangeCalendar.GridBody>
                {(date) => <RangeCalendar.Cell date={date} />}
              </RangeCalendar.GridBody>
            </RangeCalendar.Grid>
          </RangeCalendar>
        </DateRangePicker.Popover>
      </DateRangePicker>
      {seasonProblem ? (
        <p className="type-small text-danger" role="alert">
          {t.dynamic(`console.onb.structure.season.problem.${seasonProblem}`, "")}
        </p>
      ) : (
        <Button size="sm" variant="ghost" onPress={() => setEditSeason(false)}>
          {t("console.onb.structure.done")}
        </Button>
      )}
    </div>
  ) : (
    <div className="flex items-center gap-3">
      <p className="type-small min-w-0 flex-1 font-medium">
        {t("console.onb.structure.seasonSummary", {
          name: seasonName.trim(),
          start: formatDay(seasonStart, locale),
          end: formatDay(seasonEnd, locale),
        })}
      </p>
      <Button
        aria-label={t("console.onb.structure.editLabel", { name: seasonName.trim() })}
        size="sm"
        variant="secondary"
        onPress={() => setEditSeason(true)}
      >
        {t("console.onb.structure.edit")}
      </Button>
    </div>
  );

  return (
    <StepShell
      canContinue={named > 0 && (live !== null || seasonCheck?.ok === true)}
      context={
        <ContextNote title={t("console.onb.structure.whyTitle")}>
          {t("console.onb.structure.why")}
        </ContextNote>
      }
      footnote={
        <span role="status">
          {live
            ? t("console.onb.structure.createsLive", {
                branches: named,
                teams: teams.length,
                season: live.name,
              })
            : t("console.onb.structure.creates", {
                branches: named,
                teams: teams.length,
                season: seasonName.trim(),
              })}
        </span>
      }
      illustration="structure"
      subtitle={t("console.onb.structure.subtitle")}
      title={t("console.onb.structure.title")}
      onContinue={async () => {
        try {
          await apply();
        } catch (e) {
          if (e instanceof Error && e.name === "StepProblem") throw e;
          throw new Error(errorText(e, t("console.onb.error")), { cause: e });
        }
      }}
    >
      {aiOn ? (
        <div className="space-y-3">
          <Button
            aria-expanded={describeOpen}
            size="sm"
            variant="secondary"
            onPress={() => setDescribeOpen((o) => !o)}
          >
            <AiMark size={16} />
            {t("console.onb.structure.describe.open")}
          </Button>
          {describeOpen ? (
            <div className="space-y-3 rounded-surface border border-separator p-3">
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
                <AiMark size={16} />
                {t("console.onb.structure.describe.draft")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {drafted ? (
        <p
          className={clsx(
            "type-small inline-flex items-center gap-1.5",
            drafted === "ok" ? "text-muted" : "text-warning",
          )}
          role="status"
        >
          <AiMark size={14} />
          {drafted === "ok"
            ? t("console.onb.structure.describe.drafted")
            : t("console.onb.structure.describe.failed")}
        </p>
      ) : null}

      <section aria-labelledby="onb-branches" className="space-y-3">
        <h2 className="type-small font-medium" id="onb-branches">
          {t("console.onb.structure.branches")}
        </h2>
        <ul className="space-y-2">
          {rows.map((r, i) => {
            const settled = i === 0 && !editMain && r.name.trim() && r.city.trim();
            return (
              <li key={i} className="rounded-surface border border-separator p-3">
                {settled ? (
                  <div className="flex items-center gap-3">
                    <p className="type-small min-w-0 flex-1">
                      <span className="bidi-name font-semibold" dir="auto">
                        {t("console.onb.structure.rowSummary", {
                          name: r.name.trim(),
                          city: cityLabel(r),
                        })}
                      </span>
                    </p>
                    <Chip size="sm" variant="soft">
                      {t("console.onb.structure.main")}
                    </Chip>
                    <Button
                      aria-label={t("console.onb.structure.editLabel", { name: r.name.trim() })}
                      size="sm"
                      variant="secondary"
                      onPress={() => setEditMain(true)}
                    >
                      {t("console.onb.structure.edit")}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField
                        fullWidth
                        value={r.name}
                        onChange={(v) => patchRow(i, { name: v })}
                      >
                        <Label>{t("console.onb.structure.branchNameField")}</Label>
                        <Input maxLength={80} />
                      </TextField>
                      <CityField
                        country={country}
                        error={
                          cityMissing.includes(i) ? t("console.onb.structure.cityRequired") : null
                        }
                        label={t("console.onb.structure.branchCity", { n: i + 1 })}
                        locale={locale}
                        other={r.other}
                        value={r.city}
                        onChange={(c) => patchRow(i, c)}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      {i === 0 ? (
                        <>
                          <Chip size="sm" variant="soft">
                            {t("console.onb.structure.main")}
                          </Chip>
                          <span className="flex-1" />
                          {r.name.trim() && r.city.trim() ? (
                            <Button size="sm" variant="ghost" onPress={() => setEditMain(false)}>
                              {t("console.onb.structure.done")}
                            </Button>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <span className="flex-1" />
                          <Button
                            aria-label={t("console.onb.structure.removeBranch", {
                              name: r.name.trim() || String(i + 1),
                            })}
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              setCityMissing([]);
                              changeRows(rows.filter((_, j) => j !== i));
                            }}
                          >
                            <TrashBin aria-hidden className="size-4" />
                            {t("console.onb.structure.remove")}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {maxBranches !== null ? (
          <div className="space-y-1.5">
            <p
              className={clsx(
                "type-small flex items-center gap-1",
                allowance.over > 0 ? "text-warning" : "text-muted",
              )}
            >
              <span>
                {planName
                  ? t("console.onb.structure.allowance", {
                      used: allowance.used,
                      max: maxBranches,
                      plan: planName,
                    })
                  : t("console.onb.structure.allowanceNoPlan", {
                      used: allowance.used,
                      max: maxBranches,
                    })}
              </span>
              <InlineHelp
                label={t("console.onb.structure.allowanceHelp")}
                whatItChanges={t("console.onb.structure.allowanceHelp.changes")}
                whatItIs={t("console.onb.structure.allowanceHelp.what", { max: maxBranches })}
              />
            </p>
            <ProgressBar
              aria-label={t("console.onb.structure.allowanceMeter")}
              color={allowance.over > 0 ? "warning" : "accent"}
              maxValue={Math.max(1, maxBranches)}
              size="sm"
              value={Math.min(allowance.used, maxBranches)}
            >
              <ProgressBar.Track>
                <ProgressBar.Fill />
              </ProgressBar.Track>
            </ProgressBar>
            {allowance.over > 0 ? (
              <p className="type-caption text-warning" role="status">
                {t("console.onb.structure.allowanceOver", { over: allowance.over })}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="type-small text-muted">
            {t("console.onb.structure.allowanceUnlimited", { used: allowance.used })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            isDisabled={noRoom || !allowance.canAdd}
            size="sm"
            variant="secondary"
            onPress={() =>
              changeRows([
                ...rows,
                { name: "", city: rows[0]?.city ?? "", other: rows[0]?.other ?? false },
              ])
            }
          >
            <Plus aria-hidden className="size-4" />
            {t("console.onb.structure.addBranch")}
          </Button>
          {noRoom || !allowance.canAdd ? (
            <span className="type-caption text-muted">{t("console.onb.structure.atLimit")}</span>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="onb-season" className="space-y-2">
        <h2 className="type-small font-medium" id="onb-season">
          {t("console.onb.structure.season")}
        </h2>
        <div className="rounded-surface border border-separator p-3">{seasonView}</div>
      </section>

      <section aria-labelledby="onb-teams" className="space-y-3">
        <h2 className="type-small font-medium" id="onb-teams">
          {t("console.onb.structure.teams")}
        </h2>
        {enabledSports.length === 0 ? (
          <p className="type-small text-muted">{t("console.onb.structure.noSports")}</p>
        ) : showTemplates ? (
          enabledSports.map((s) => (
            <SportTeamsRow
              key={s}
              ageGroups={STRUCTURE_TEMPLATES[s].ageGroups}
              chosen={agesFor(s)}
              name={t.dynamic(`console.signup.sport.${s}`, sport(s).name)}
              open={openSports[s] ?? defaultOpen.includes(s)}
              suggested={STRUCTURE_TEMPLATES[s].defaults}
              onOpenChange={(o) => setOpenSports((m) => ({ ...m, [s]: o }))}
              onSetAll={(all) => changeAges(s, all ? [...STRUCTURE_TEMPLATES[s].ageGroups] : [])}
              onToggle={(g) => toggleAge(s, g)}
              onUseSuggested={() => changeAges(s, [...STRUCTURE_TEMPLATES[s].defaults])}
            />
          ))
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-surface border border-separator p-3">
            <p className="type-small min-w-0 flex-1 text-muted">
              {t("console.onb.structure.teamsNone")}
            </p>
            <Button size="sm" variant="secondary" onPress={() => setShowTemplates(true)}>
              {t("console.onb.structure.teamsAdd")}
            </Button>
          </div>
        )}
      </section>
    </StepShell>
  );
}

/** A `YYYY-MM-DD` as a calendar date; an unreadable value falls back to today's start of range. */
function safeDate(iso: string) {
  try {
    return parseDate(iso);
  } catch {
    return parseDate(academyToday());
  }
}
