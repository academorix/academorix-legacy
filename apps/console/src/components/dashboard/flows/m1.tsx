import { useT } from "@/lib/i18n";

type Translate = ReturnType<typeof useT>;
import { formatBps } from "@/components/dashboard/format";
import type { AdminSeasonRow, AdminStructure } from "@academorix/api";
import {
  defaultAgeRule,
  REGISTRY_SPORTS,
  sport,
  type ScopeNode,
  type SportKey,
} from "@academorix/domain";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { branchForm } from "@academorix/definitions/forms";
import { Button } from "@heroui/react";

import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { fieldHelp } from "../help/registry";
import { SportTag } from "../programme";
import { defineCreateFlow, stepFields, type StepRenderProps } from "./types";

/** Seasons and branches sit under an organization node of the scope tree (ScopePicker). */
const isOrganization = (n: ScopeNode) => n.type === "organization";

/*
 * M1 — Structure & Seasons create flows (live: they write through Refine's data
 * provider). The region flow lives with its page (`regions/regions-view.tsx`).
 */

const pct = formatBps;
let seq = 0;
const key = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`;

/** One sub-field of a repeatable row, rendered with the shared Field component. */
function SubField({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField<FormValues>;
  value: FieldValue;
  error?: string;
  onChange: (v: FieldValue) => void;
}) {
  return (
    <div data-field={field.name}>
      <Field
        error={error}
        field={field}
        value={value}
        onBlur={() => undefined}
        onChange={onChange}
      />
    </div>
  );
}

// --- season (focus) ---------------------------------------------------------------------

export interface WindowDraft {
  key: string;
  name: string;
  /** `datetime-local` values (local time). */
  opensAt: string;
  closesAt: string;
  capacity: number | null;
  kind: "season" | "programme";
  sportKey: SportKey;
}

export interface RuleDraft {
  key: string;
  ageGroup: string;
  minAge: number | null;
  maxAge: number | null;
}

export interface SeasonFlowValues {
  [k: string]: unknown;
  organizationScopeId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  ageCutoff: string;
  windows: WindowDraft[];
  rules: RuleDraft[];
}

export interface SeasonFlowData {
  organizations: readonly { scopeId: string; name: string; isDefault: boolean }[];
  seasons: readonly AdminSeasonRow[];
  /** Sports the tenant has switched on (for sport-only windows). */
  sports: readonly SportKey[];
}

function WindowsStep({
  values,
  set,
  data,
  errors,
  showErrors,
}: StepRenderProps<SeasonFlowValues, SeasonFlowData>) {
  const t = useT();
  const update = (i: number, patch: Partial<WindowDraft>) =>
    set(
      "windows",
      values.windows.map((w, j) => (j === i ? { ...w, ...patch } : w)),
    );
  const sports = data.sports.length ? data.sports : REGISTRY_SPORTS;
  return (
    <div className="space-y-3">
      {values.windows.length === 0 ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-3 text-muted">
          {t("console.flows.m1.noWindowsYetRegistrationStays")}
        </p>
      ) : null}
      {values.windows.map((w, i) => {
        const e = (k: string) => (showErrors ? errors[`windows.${i}.${k}`] : undefined);
        return (
          <fieldset key={w.key} className="rounded-lg border border-separator p-4">
            <legend className="sr-only">{t("console.flows.m1.windowN", { n: i + 1 })}</legend>
            <div className="mb-3 flex items-center justify-between">
              <span className="type-label text-muted">
                {t("console.flows.m1.windowN", { n: i + 1 })}
              </span>
              <Button
                isIconOnly
                aria-label={t("console.flows.m1.removeWindow", { name: w.name || String(i + 1) })}
                size="sm"
                variant="ghost"
                onPress={() =>
                  set(
                    "windows",
                    values.windows.filter((_, j) => j !== i),
                  )
                }
              >
                <TrashBin aria-hidden className="size-4" />
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SubField
                error={e("name")}
                field={{
                  name: `windows.${i}.name`,
                  label: t("console.onb.staff.name"),
                  kind: "text",
                  required: true,
                  placeholder: t("console.flows.m1.earlyBird"),
                }}
                value={w.name}
                onChange={(v) => update(i, { name: String(v ?? "") })}
              />
              <SubField
                field={{
                  name: `windows.${i}.kind`,
                  label: t("console.flows.m1.admitsInto"),
                  kind: "select",
                  options: [
                    { id: "season", label: t("console.flows.m1.wholeSeason") },
                    { id: "programme", label: t("console.flows.m1.oneSport") },
                  ],
                }}
                value={w.kind}
                onChange={(v) => update(i, { kind: v === "programme" ? "programme" : "season" })}
              />
              {w.kind === "programme" ? (
                <SubField
                  field={{
                    name: `windows.${i}.sportKey`,
                    label: t("console.athletes.list.sport"),
                    kind: "select",
                    options: sports.map((k) => ({ id: k, label: sport(k).name })),
                  }}
                  value={w.sportKey}
                  onChange={(v) => update(i, { sportKey: (v ?? sports[0]) as SportKey })}
                />
              ) : null}
              <SubField
                field={{
                  name: `windows.${i}.capacity`,
                  label: t("console.flows.m1.placesEmptyUncapped"),
                  kind: "number",
                  min: 1,
                }}
                value={w.capacity}
                onChange={(v) => update(i, { capacity: typeof v === "number" ? v : null })}
              />
              <SubField
                field={{
                  name: `windows.${i}.opensAt`,
                  label: t("console.flows.m1.opens"),
                  kind: "datetime",
                  required: true,
                }}
                value={w.opensAt}
                onChange={(v) => update(i, { opensAt: String(v ?? "") })}
              />
              <SubField
                error={e("closesAt")}
                field={{
                  name: `windows.${i}.closesAt`,
                  label: t("console.flows.m1.closes"),
                  kind: "datetime",
                  required: true,
                }}
                value={w.closesAt}
                onChange={(v) => update(i, { closesAt: String(v ?? "") })}
              />
            </div>
          </fieldset>
        );
      })}
      <Button
        variant="secondary"
        onPress={() =>
          set("windows", [
            ...values.windows,
            {
              key: key(),
              name: values.windows.length ? "" : t("console.flows.m1.mainRegistration"),
              opensAt: `${values.startsOn}T08:00`,
              closesAt: `${values.startsOn}T23:00`,
              capacity: null,
              kind: "season",
              sportKey: (data.sports[0] ?? "football") as SportKey,
            },
          ])
        }
      >
        <Plus aria-hidden className="size-4" />
        {t("console.flows.m1.addWindow")}
      </Button>
    </div>
  );
}

const USUAL_GROUPS = ["U8", "U10", "U12", "U14", "U16"];

function RulesStep({
  values,
  set,
  errors,
  showErrors,
}: StepRenderProps<SeasonFlowValues, SeasonFlowData>) {
  const t = useT();
  const update = (i: number, patch: Partial<RuleDraft>) =>
    set(
      "rules",
      values.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    );
  const missing = USUAL_GROUPS.filter(
    (g) => !values.rules.some((r) => r.ageGroup.trim().toUpperCase() === g),
  );
  return (
    <div className="space-y-3">
      {values.rules.length === 0 ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-3 text-muted">
          {t("console.flows.m1.noAgeRulesAnyAge")}
        </p>
      ) : null}
      {values.rules.map((r, i) => {
        const e = (k: string) => (showErrors ? errors[`rules.${i}.${k}`] : undefined);
        return (
          <div key={r.key} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-3">
            <SubField
              error={e("ageGroup")}
              field={{
                name: `rules.${i}.ageGroup`,
                label: t("console.athletes.register.ageGroup"),
                kind: "text",
                required: true,
                placeholder: "U10",
              }}
              value={r.ageGroup}
              onChange={(v) => update(i, { ageGroup: String(v ?? "") })}
            />
            <SubField
              field={{
                name: `rules.${i}.minAge`,
                label: t("console.flows.m1.youngest"),
                kind: "number",
                min: 3,
                max: 60,
              }}
              value={r.minAge}
              onChange={(v) => update(i, { minAge: typeof v === "number" ? v : null })}
            />
            <SubField
              error={e("maxAge")}
              field={{
                name: `rules.${i}.maxAge`,
                label: t("console.ops.reports.chart.oldest"),
                kind: "number",
                min: 3,
                max: 60,
                required: true,
              }}
              value={r.maxAge}
              onChange={(v) => update(i, { maxAge: typeof v === "number" ? v : null })}
            />
            <Button
              isIconOnly
              aria-label={t("console.flows.m1.removeRule", {
                name: r.ageGroup || t("console.flows.m1.ruleFallback"),
              })}
              className="mt-6"
              size="sm"
              variant="ghost"
              onPress={() =>
                set(
                  "rules",
                  values.rules.filter((_, j) => j !== i),
                )
              }
            >
              <TrashBin aria-hidden className="size-4" />
            </Button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onPress={() =>
            set("rules", [
              ...values.rules,
              { key: key(), ageGroup: "", minAge: null, maxAge: null },
            ])
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("console.care.safety.settings.addRule")}
        </Button>
        {missing.length ? (
          <Button
            variant="ghost"
            onPress={() =>
              set("rules", [
                ...values.rules,
                ...missing.flatMap((g) => {
                  const d = defaultAgeRule(g, values.ageCutoff);
                  return d
                    ? [{ key: key(), ageGroup: d.ageGroup, minAge: d.minAge, maxAge: d.maxAge }]
                    : [];
                }),
              ])
            }
          >
            {t("console.flows.m1.addUsualBands", { groups: missing.join(", ") })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export const seasonFlow = (t: Translate) =>
  defineCreateFlow<SeasonFlowValues, SeasonFlowData>({
    id: "m1.season",
    resource: "seasons",
    tier: "focus",
    module: "M1",
    title: t("console.flows.m1.newSeason"),
    description: t("console.flows.m1.newSeasonsStartAsUpcoming"),
    submitLabel: t("console.flows.m1.createSeason"),
    review: true,
    initialValues: (d) => {
      const org = d.organizations.find((o) => o.isDefault) ?? d.organizations[0];
      const latest = d.seasons
        .filter((s) => s.season.organizationScopeId === org?.scopeId)
        .map((s) => s.season)
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
      const y = latest ? Number(latest.startsOn.slice(0, 4)) + 1 : new Date().getFullYear();
      return {
        organizationScopeId: org?.scopeId ?? "",
        name: `${y}/${String(y + 1).slice(2)}`,
        startsOn: `${y}-09-01`,
        endsOn: `${y + 1}-06-30`,
        ageCutoff: `${y}-12-31`,
        windows: [],
        rules: [],
      };
    },
    steps: [
      {
        id: "details",
        title: t("console.goals.fact.description"),
        description: t("console.flows.m1.theOrganizationTheDatesAnd"),
        fields: (d) => [
          {
            name: "organizationScopeId",
            label: t("console.settings.organization.title"),
            kind: "scope",
            required: true,
            allow: isOrganization,
            help: fieldHelp("newSeason", "organization", {
              page: "seasons",
              tab: "faq",
              item: "oneActive",
            }),
          },
          {
            name: "name",
            label: t("console.onb.staff.name"),
            kind: "text",
            required: true,
            placeholder: "2027/28",
            help: fieldHelp("newSeason", "name"),
          },
          {
            name: "startsOn",
            label: t("console.flows.m1.startsOn"),
            kind: "date",
            required: true,
            help: fieldHelp("newSeason", "startsOn", {
              page: "seasons",
              tab: "howTo",
              item: "create",
            }),
          },
          {
            name: "endsOn",
            label: t("console.finance.expenses.field.endsOn"),
            kind: "date",
            required: true,
            help: fieldHelp("newSeason", "endsOn", { page: "seasons", tab: "faq", item: "undo" }),
          },
          {
            name: "ageCutoff",
            label: t("console.flows.m1.ageCutOff"),
            kind: "date",
            required: true,
            description: t("console.flows.m1.ageGroupsUseAgeOn"),
            help: fieldHelp("newSeason", "ageCutoff", {
              page: "seasons",
              tab: "faq",
              item: "cutoff",
            }),
          },
        ],
        validate: (v): Record<string, string> =>
          v.endsOn && v.startsOn && v.endsOn <= v.startsOn
            ? { endsOn: t("console.flows.m1.mustBeAfterStart") }
            : {},
      },
      {
        id: "windows",
        title: t("console.flows.m1.registrationWindows"),
        description: t("console.flows.m1.whenRegistrationsAreAcceptedAnd"),
        help: fieldHelp("newSeason", "windows", { page: "seasons", tab: "faq", item: "noWindows" }),
        render: (p) => <WindowsStep {...p} />,
        validate: (v) => {
          const e: Record<string, string> = {};
          v.windows.forEach((w, i) => {
            if (!w.name.trim()) e[`windows.${i}.name`] = t("console.flows.m1.enterName");
            if (!(w.closesAt > w.opensAt))
              e[`windows.${i}.closesAt`] = t("console.flows.m1.mustCloseAfterOpens");
          });
          return e;
        },
        summarize: (v) =>
          v.windows.length
            ? v.windows.map((w) => ({
                label: w.name || t("console.seasonDetail.window"),
                value: (
                  <span className="flex flex-wrap items-center gap-1.5">
                    {w.kind === "programme" ? (
                      <SportTag sportKey={w.sportKey} />
                    ) : (
                      t("console.flows.m1.wholeSeason")
                    )}
                    <span className="type-data">
                      {w.opensAt.replace("T", " ")} → {w.closesAt.replace("T", " ")}
                    </span>
                    <span className="text-muted">
                      {w.capacity
                        ? t("console.flows.m1.placesCount", { count: w.capacity })
                        : t("console.flows.m1.uncapped")}
                    </span>
                  </span>
                ),
              }))
            : [
                {
                  label: t("console.flows.m1.windows"),
                  value: t("console.flows.m1.noneRegistrationClosed"),
                },
              ],
      },
      {
        id: "age-rules",
        title: t("console.flows.m1.ageRules"),
        description: t("console.flows.m1.whichAgesEachGroupAdmits"),
        help: fieldHelp("newSeason", "ageRules", { page: "seasons", tab: "howTo", item: "rules" }),
        render: (p) => <RulesStep {...p} />,
        validate: (v) => {
          const e: Record<string, string> = {};
          const seen = new Set<string>();
          v.rules.forEach((r, i) => {
            const g = r.ageGroup.trim().toUpperCase();
            if (!g) e[`rules.${i}.ageGroup`] = t("console.flows.m1.enterAgeGroup");
            else if (seen.has(g))
              e[`rules.${i}.ageGroup`] = t("console.flows.m1.alreadyListed", { group: g });
            seen.add(g);
            if (r.maxAge === null) e[`rules.${i}.maxAge`] = t("console.flows.m1.enterOldest");
            else if (r.minAge !== null && r.minAge > r.maxAge)
              e[`rules.${i}.maxAge`] = t("console.flows.m1.oldestGeYoungest");
          });
          return e;
        },
        summarize: (v) =>
          v.rules.length
            ? v.rules.map((r) => ({
                label: r.ageGroup || t("console.flows.m1.ruleLabel"),
                value: (
                  <span className="type-data">
                    {r.minAge !== null
                      ? `${r.minAge}–${r.maxAge}`
                      : t("console.flows.m1.upTo", { max: r.maxAge })}
                  </span>
                ),
              }))
            : [{ label: t("console.flows.m1.ageRules"), value: t("console.flows.m1.noneAnyAge") }],
      },
    ],
  });

// --- branch (focus) ---------------------------------------------------------------------

export interface BranchFlowValues {
  [k: string]: unknown;
  name: string;
  organizationScopeId: string;
  address: string;
  city: string;
  regionId: string;
  sports: string[];
  capacity: number | null;
  facilities: string;
}

export const branchFlow = (t: Translate) =>
  defineCreateFlow<BranchFlowValues, AdminStructure>({
    id: "m1.branch",
    resource: "branches",
    tier: "focus",
    module: "M1",
    title: t("console.flows.m1.newBranch"),
    description: t("console.flows.m1.aBranchIsAPhysical"),
    submitLabel: t("console.flows.m1.addBranch"),
    review: true,
    initialValues: (s) => ({
      name: "",
      organizationScopeId:
        s.organizations.find((o) => o.organization.isDefault)?.organization.scopeId ?? "",
      address: "",
      city: "",
      regionId: s.regions[0]?.id ?? "",
      sports: [],
      capacity: null,
      facilities: "",
    }),
    // Fields and rules come from @academorix/forms' `branchForm` (zod schema + coded fields);
    // CreateFlow still paces, renders and reviews them exactly as before.
    steps: [
      {
        id: "details",
        title: t("console.goals.fact.description"),
        fields: (s) => stepFields(branchForm, "details", s),
        validate: (v, s) => branchForm.validateStep("details", v, s),
      },
      {
        id: "region",
        title: t("console.settings.general.regionCurrency"),
        description: t("console.flows.m1.theRegionDecidesTheCurrency"),
        fields: (s) => stepFields(branchForm, "region", s),
        validate: (v, s) => branchForm.validateStep("region", v, s),
        render: ({ values, data }) => {
          const r = data.regions.find((x) => x.id === values.regionId);
          return r ? (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [t("console.settings.general.currency"), r.currency],
                [t("console.commerce.orders.detail.vat"), pct(r.taxBps)],
                [t("console.settings.general.timeZone"), r.timezone],
                [t("console.flows.m1.countries"), r.countries.join(", ")],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-surface-secondary p-3">
                  <dt className="type-label text-muted">{label}</dt>
                  <dd className="type-data mt-1 font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null;
        },
      },
      {
        id: "sports",
        title: t("console.flows.m1.sportsFacilities"),
        fields: (s) => stepFields(branchForm, "sports", s),
        validate: (v, s) => branchForm.validateStep("sports", v, s),
      },
    ],
  });
