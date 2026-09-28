import type { AdminSeasonRow, AdminStructure } from "@academorix/api";
import { defaultAgeRule, REGISTRY_SPORTS, sport, type SportKey } from "@academorix/domain";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { SportTag } from "../programme";
import { defineCreateFlow, type StepRenderProps } from "./types";

/*
 * M1 — Structure & Seasons create flows (live: they write through Refine's data
 * provider). Region is a drawer-tier stub until a region write API exists.
 */

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;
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
          No windows yet — registration stays closed until one opens. You can add windows later from
          the season page.
        </p>
      ) : null}
      {values.windows.map((w, i) => {
        const e = (k: string) => (showErrors ? errors[`windows.${i}.${k}`] : undefined);
        return (
          <fieldset key={w.key} className="rounded-lg border border-separator p-4">
            <legend className="sr-only">Window {i + 1}</legend>
            <div className="mb-3 flex items-center justify-between">
              <span className="type-label text-muted">Window {i + 1}</span>
              <Button
                isIconOnly
                aria-label={`Remove window ${w.name || i + 1}`}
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
                  label: "Name",
                  kind: "text",
                  required: true,
                  placeholder: "Early bird",
                }}
                value={w.name}
                onChange={(v) => update(i, { name: String(v ?? "") })}
              />
              <SubField
                field={{
                  name: `windows.${i}.kind`,
                  label: "Admits into",
                  kind: "select",
                  options: [
                    { id: "season", label: "Whole season" },
                    { id: "programme", label: "One sport" },
                  ],
                }}
                value={w.kind}
                onChange={(v) => update(i, { kind: v === "programme" ? "programme" : "season" })}
              />
              {w.kind === "programme" ? (
                <SubField
                  field={{
                    name: `windows.${i}.sportKey`,
                    label: "Sport",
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
                  label: "Places (empty = uncapped)",
                  kind: "number",
                  min: 1,
                }}
                value={w.capacity}
                onChange={(v) => update(i, { capacity: typeof v === "number" ? v : null })}
              />
              <SubField
                field={{
                  name: `windows.${i}.opensAt`,
                  label: "Opens",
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
                  label: "Closes",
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
              name: values.windows.length ? "" : "Main registration",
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
        Add window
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
          No age rules — any age may register. Ages are whole years on the cut-off date.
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
                label: "Age group",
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
                label: "Youngest",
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
                label: "Oldest",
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
              aria-label={`Remove ${r.ageGroup || "rule"}`}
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
          Add rule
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
            Add the usual bands ({missing.join(", ")})
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export const seasonFlow = defineCreateFlow<SeasonFlowValues, SeasonFlowData>({
  id: "m1.season",
  resource: "seasons",
  tier: "focus",
  module: "M1",
  title: "New season",
  description: "New seasons start as upcoming. Activate one when the current season closes.",
  submitLabel: "Create season",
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
      title: "Details",
      description: "The organization, the dates, and the age cut-off date.",
      fields: (d) => [
        {
          name: "organizationScopeId",
          label: "Organization",
          kind: "select",
          required: true,
          options: d.organizations.map((o) => ({ id: o.scopeId, label: o.name })),
        },
        { name: "name", label: "Name", kind: "text", required: true, placeholder: "2027/28" },
        { name: "startsOn", label: "Starts on", kind: "date", required: true },
        { name: "endsOn", label: "Ends on", kind: "date", required: true },
        {
          name: "ageCutoff",
          label: "Age cut-off",
          kind: "date",
          required: true,
          description: "Age groups use age on this date (U10 = under 10).",
        },
      ],
      validate: (v): Record<string, string> =>
        v.endsOn && v.startsOn && v.endsOn <= v.startsOn ? { endsOn: "Must be after the start date." } : {},
    },
    {
      id: "windows",
      title: "Registration windows",
      description:
        "When registrations are accepted, and how many places each window has. Optional.",
      render: (p) => <WindowsStep {...p} />,
      validate: (v) => {
        const e: Record<string, string> = {};
        v.windows.forEach((w, i) => {
          if (!w.name.trim()) e[`windows.${i}.name`] = "Enter a name.";
          if (!(w.closesAt > w.opensAt)) e[`windows.${i}.closesAt`] = "Must close after it opens.";
        });
        return e;
      },
      summarize: (v) =>
        v.windows.length
          ? v.windows.map((w) => ({
              label: w.name || "Window",
              value: (
                <span className="flex flex-wrap items-center gap-1.5">
                  {w.kind === "programme" ? <SportTag sportKey={w.sportKey} /> : "Whole season"}
                  <span className="type-data">
                    {w.opensAt.replace("T", " ")} → {w.closesAt.replace("T", " ")}
                  </span>
                  <span className="text-muted">
                    {w.capacity ? `${w.capacity} places` : "uncapped"}
                  </span>
                </span>
              ),
            }))
          : [{ label: "Windows", value: "None — registration stays closed" }],
    },
    {
      id: "age-rules",
      title: "Age rules",
      description: "Which ages each group admits on the cut-off date. Optional.",
      render: (p) => <RulesStep {...p} />,
      validate: (v) => {
        const e: Record<string, string> = {};
        const seen = new Set<string>();
        v.rules.forEach((r, i) => {
          const g = r.ageGroup.trim().toUpperCase();
          if (!g) e[`rules.${i}.ageGroup`] = "Enter an age group.";
          else if (seen.has(g)) e[`rules.${i}.ageGroup`] = `${g} is already listed.`;
          seen.add(g);
          if (r.maxAge === null) e[`rules.${i}.maxAge`] = "Enter the oldest age.";
          else if (r.minAge !== null && r.minAge > r.maxAge)
            e[`rules.${i}.maxAge`] = "Oldest must be ≥ youngest.";
        });
        return e;
      },
      summarize: (v) =>
        v.rules.length
          ? v.rules.map((r) => ({
              label: r.ageGroup || "Rule",
              value: (
                <span className="type-data">
                  {r.minAge !== null ? `${r.minAge}–${r.maxAge}` : `up to ${r.maxAge}`}
                </span>
              ),
            }))
          : [{ label: "Age rules", value: "None — any age may register" }],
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

export const branchFlow = defineCreateFlow<BranchFlowValues, AdminStructure>({
  id: "m1.branch",
  resource: "branches",
  tier: "focus",
  module: "M1",
  title: "New branch",
  description: "A branch is a physical venue. It bills in its region's currency.",
  submitLabel: "Add branch",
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
  steps: [
    {
      id: "details",
      title: "Details",
      fields: (s) => [
        {
          name: "name",
          label: "Name",
          kind: "text",
          required: true,
          placeholder: "Riyadh Aquatics Club",
          wide: true,
        },
        {
          name: "organizationScopeId",
          label: "Organization",
          kind: "select",
          required: true,
          options: s.organizations.map((o) => ({
            id: o.organization.scopeId,
            label: o.organization.name,
          })),
          // A level with one node is hidden (the default organization is preselected).
          hidden: () => s.organizations.length <= 1,
        },
        { name: "city", label: "City", kind: "text", required: true },
        {
          name: "address",
          label: "Address",
          kind: "text",
          placeholder: "Street, building",
          wide: true,
        },
      ],
    },
    {
      id: "region",
      title: "Region & currency",
      description:
        "The region decides the currency, VAT and time zone the branch bills and schedules in.",
      fields: (s) => [
        {
          name: "regionId",
          label: "Region",
          kind: "select",
          required: true,
          wide: true,
          options: s.regions.map((r) => ({ id: r.id, label: `${r.name} (${r.currency})` })),
        },
      ],
      render: ({ values, data }) => {
        const r = data.regions.find((x) => x.id === values.regionId);
        return r ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Currency", r.currency],
              ["VAT", pct(r.taxBps)],
              ["Time zone", r.timezone],
              ["Countries", r.countries.join(", ")],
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
      title: "Sports & facilities",
      fields: () => [
        {
          name: "sports",
          label: "Sports offered",
          kind: "multiselect",
          required: true,
          options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
        },
        {
          name: "capacity",
          label: "Capacity (athletes)",
          kind: "number",
          min: 1,
          description: "Empty = not tracked.",
        },
        {
          name: "facilities",
          label: "Facilities (one per line)",
          kind: "textarea",
          placeholder: "25m pool (6 lanes)\nChanging rooms",
        },
      ],
    },
  ],
});

// --- region (drawer, stub) ---------------------------------------------------------------

export const regionFlow = defineCreateFlow({
  id: "m1.region",
  resource: "regions",
  tier: "drawer",
  module: "M1",
  title: "New region",
  submitLabel: "Add region",
  review: false,
  stub: true,
  initialValues: () => ({ name: "", currency: "", taxBps: null, timezone: "", countries: "" }),
  steps: [
    {
      id: "region",
      title: "Region",
      fields: () => [
        { name: "name", label: "Name", kind: "text", required: true },
        {
          name: "currency",
          label: "Currency (ISO 4217)",
          kind: "text",
          required: true,
          placeholder: "AED",
        },
        {
          name: "taxBps",
          label: "VAT (basis points)",
          kind: "number",
          min: 0,
          description: "500 = 5%.",
        },
        { name: "timezone", label: "Time zone", kind: "text", placeholder: "Asia/Dubai" },
        {
          name: "countries",
          label: "Countries (ISO codes)",
          kind: "text",
          placeholder: "AE",
          wide: true,
        },
      ],
    },
  ],
});
