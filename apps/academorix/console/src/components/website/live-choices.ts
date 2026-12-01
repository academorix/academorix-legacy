import type { SiteChoice, SiteLiveKind, SiteLocale, SiteText } from "@academorix/domain";

/*
 * The records a live section shows, chosen one by one (plan sites-builder-2026-11-12 §3, §4,
 * review F1/F6): what each kind of choice carries, the edits on the chosen list, and the
 * pickers' options built from the owning services' own console lists (so the editor only offers
 * what this person may read). Nothing an owner wrote for staff (a team, plan, branch or session
 * name) is ever copied into a choice: the public label starts empty and the academy types it.
 *
 * No imports at runtime: `scripts/__tests__/website-features.test.mjs` runs this file directly. The
 * domain's limits (`SITE_V2_LIMITS.choices`, `SITE_GROUP_FLOOR`) are passed in by the caller.
 */

/** The per-language fields a choice of each kind has besides its public label. */
export type ChoiceField = "description" | "place" | "address";

export const CHOICE_FIELDS: Record<SiteLiveKind, readonly ChoiceField[]> = {
  programmes: ["description"],
  schedule: [],
  trials: ["place"],
  fees: ["description"],
  branches: ["address"],
  coaches: ["description"],
};

/** The kind of record each live section chooses from. */
export const CHOICE_SOURCE: Record<SiteLiveKind, "team" | "trial" | "plan" | "branch" | "staff"> = {
  programmes: "team",
  schedule: "team",
  trials: "trial",
  fees: "plan",
  branches: "branch",
  coaches: "staff",
};

const setText = (t: SiteText | undefined, lang: SiteLocale, value: string): SiteText => {
  const next: SiteText = { ...t };
  if (value === "") delete next[lang];
  else next[lang] = value;
  return next;
};

/**
 * Choose `ref`: appended with an empty public label (never the internal name). Already chosen,
 * or `max` reached: the list as it was.
 */
export function addChoice(items: readonly SiteChoice[], ref: string, max: number): SiteChoice[] {
  if (items.length >= max || items.some((c) => c.ref === ref)) return [...items];
  return [...items, { ref, label: {} }];
}

export const removeChoice = (items: readonly SiteChoice[], ref: string): SiteChoice[] =>
  items.filter((c) => c.ref !== ref);

/** Move a choice one place up (`-1`) or down (`1`); at an end it stays. */
export function moveChoice(items: readonly SiteChoice[], ref: string, by: -1 | 1): SiteChoice[] {
  const from = items.findIndex((c) => c.ref === ref);
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** Type one language of a choice's label or one of its fields; an emptied language is dropped. */
export function setChoiceText(
  items: readonly SiteChoice[],
  ref: string,
  field: "label" | ChoiceField,
  lang: SiteLocale,
  value: string,
): SiteChoice[] {
  return items.map((c) => {
    if (c.ref !== ref) return c;
    const next: SiteChoice = { ...c, [field]: setText(c[field], lang, value) };
    // An optional field emptied in every language goes away instead of staying as `{}`.
    if (field !== "label" && !Object.keys(next[field] ?? {}).length) delete next[field];
    return next;
  });
}

/** The chosen records without a public label in `lang` (Publish needs the default language). */
export const unlabelled = (items: readonly SiteChoice[], lang: SiteLocale): string[] =>
  items.filter((c) => !c.label[lang]?.trim()).map((c) => c.ref);

// --- the pickers' options ---------------------------------------------------------------------

/** One record a picker offers, in the editor only: `name` is the staff's own name for it. */
export interface ChoiceOption {
  id: string;
  name: string;
  /** A second line that tells records apart (age group and branch, a date, a price). */
  detail: string;
  /** Why it can't be chosen: a group under the floor never appears on a public page. */
  blocked: "small" | null;
}

interface TeamRow {
  team: {
    id: string;
    name: string;
    status: string;
    capacity: number;
    ageGroup: string;
  };
  branchName: string;
}

/** Active teams; a team with fewer places than `floor` is listed but can't be chosen. */
export function teamOptions(rows: readonly TeamRow[], floor: number): ChoiceOption[] {
  return rows
    .filter((r) => r.team.status === "active")
    .map((r) => ({
      id: r.team.id,
      name: r.team.name,
      detail: [r.team.ageGroup, r.branchName].filter(Boolean).join(" · "),
      blocked: r.team.capacity < floor ? ("small" as const) : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface EventRow {
  event: {
    id: string;
    kind: string;
    status: string;
    title: string;
    startsAt: string;
  };
  team: { name: string };
}

/**
 * Trial sessions still to come and not cancelled, soonest first. `when` formats the start for
 * the second line (the console's own date format).
 */
export function trialOptions(
  rows: readonly EventRow[],
  now: number,
  when: (iso: string) => string,
): ChoiceOption[] {
  return rows
    .filter(
      (r) =>
        r.event.kind === "trial" &&
        r.event.status === "scheduled" &&
        Date.parse(r.event.startsAt) > now,
    )
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))
    .map((r) => ({
      id: r.event.id,
      name: r.event.title || r.team.name,
      detail: [when(r.event.startsAt), r.team.name].filter(Boolean).join(" · "),
      blocked: null,
    }));
}

interface PlanRow {
  id: string;
  name: string;
  price: { amountMinor: number; currency: string };
}

/** Membership plans with their price (formatted by the caller from integer minor units). */
export function planOptions(
  plans: readonly PlanRow[],
  price: (p: PlanRow["price"]) => string,
): ChoiceOption[] {
  return plans
    .map((p) => ({ id: p.id, name: p.name, detail: price(p.price), blocked: null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface StructureRows {
  organizations: readonly {
    branches: readonly { branch: { scopeId: string; name: string; city: string } }[];
  }[];
}

/** Every branch the structure lists (once each), by name. */
export function branchOptions(s: StructureRows): ChoiceOption[] {
  const seen = new Map<string, ChoiceOption>();
  for (const o of s.organizations)
    for (const { branch: b } of o.branches)
      if (!seen.has(b.scopeId))
        seen.set(b.scopeId, { id: b.scopeId, name: b.name, detail: b.city, blocked: null });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
