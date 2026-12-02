/**
 * The table behind the plan-value tokens (`./plan-tokens.constant.ts`): every plan-value key with its value.
 *
 * Two layers, in this order, as for the price table (`./book.constant.ts`):
 *   1. `codePlanValues()`: the plan tables in code (`@academorix/domain` through `src/functions/marketing/plan-facts.function.ts`:
 *      the trial, the plan catalogue's capacity, allowances, fees and terms, the add-ons' included
 *      units, the packs, the meters and the founding offer). It is the fallback and what the
 *      endpoint serves while the flag `billing.catalogue.fromRecord` is off.
 *   2. `overlayPlanCatalogue(table, catalogue)`: what the public catalogue
 *      (`GET /website/public/catalogue`, `src/constants/website/catalogue.constant.ts`) says, key by key. Once Ops
 *      approves a catalogue version its values win; a key the catalogue does not carry keeps the
 *      code's value.
 *
 * A value that is "unlimited" in the plan tables (null) has no key: a sentence about it is written
 * as words, not as a token.
 */
import type { PublicCatalogue } from "@academorix/api";

import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
  METERS,
  PACKS,
  PLAN_CATALOGUE,
  SIDEKICK_PACKS,
  TRIAL_DAYS,
  VIDEO_PACKS,
  type AcademyPlanId,
} from "../../../functions/marketing/plan-facts.function";
import type { PlanValueTable } from "./plan-tokens.constant";

/**
 * The trial days the pricing answer names for the two reminders ("We remind you on day 10 and day
 * 14"). `@academorix/domain` dropped `TRIAL_REMINDER_DAYS` (ddf302d625: trial notices are now
 * offsets from the trial's end, `TRIAL_NOTICE_OFFSETS`), so the page keeps the days it printed until
 * its copy is reconciled with that notice schedule (a finding of ACA-2546, not decided here).
 */
const TRIAL_REMINDER_DAYS: readonly number[] = [10, 14];

/** Basis points to the percentage a sentence prints before its "%": 150 → 1.5. */
const pct = (bps: number): number => bps / 100;

/** The units an add-on includes on a plan, or undefined when it includes none. */
function includedOn(on: {
  kind: string;
  quantity?: number | null;
  includedUnits?: number | null;
}): number | undefined {
  if (on.kind === "included" && typeof on.quantity === "number") return on.quantity;
  if (on.kind === "price" && typeof on.includedUnits === "number") return on.includedUnits;
  return undefined;
}

type CapacityLike = {
  athletes: number;
  athleteTolerancePct: number;
  academies: number;
  branches: number | null;
  staffLogins: number | null;
};

function putPlan(
  table: PlanValueTable,
  plan: string,
  p: {
    capacity: CapacityLike;
    allowances: Readonly<Record<string, number>>;
    payFeeBps: number;
    minimumTermMonths: number;
  },
) {
  const put = (field: string, value: number | null | undefined) => {
    if (typeof value === "number" && Number.isFinite(value)) table[`${plan}.${field}`] = value;
  };
  // 0 is how the catalogue writes "no fixed number" for athletes and academies: no key, as null.
  put("athletes", p.capacity.athletes || null);
  put("academies", p.capacity.academies || null);
  put("branches", p.capacity.branches);
  put("staff_logins", p.capacity.staffLogins);
  put("tolerance_pct", p.capacity.athleteTolerancePct);
  put("fee_pct", pct(p.payFeeBps));
  put("term_months", p.minimumTermMonths);
  put("ai_credits", p.allowances["ai.credits"]);
  const footage = p.allowances["video.footage_minutes"];
  put("video_hours", typeof footage === "number" ? footage / 60 : null);
  put("api_requests", p.allowances["api.requests"]);
  put("storage_gb", p.allowances["storage.gb_month"]);
  put("sms", p.allowances.sms);
  put("whatsapp", p.allowances.whatsapp);
  put("email_bulk", p.allowances["email.bulk"]);
  put("stream_stored", p.allowances["stream.minutes_stored"]);
  put("stream_delivered", p.allowances["stream.minutes_delivered"]);
}

/** The plan tables in code, as a plan-value table. */
export function codePlanValues(): PlanValueTable {
  const table: PlanValueTable = {
    "trial.days": TRIAL_DAYS,
    ...(TRIAL_REMINDER_DAYS[0] === undefined ? {} : { "trial.reminder_1": TRIAL_REMINDER_DAYS[0] }),
    ...(TRIAL_REMINDER_DAYS[1] === undefined ? {} : { "trial.reminder_2": TRIAL_REMINDER_DAYS[1] }),
    "plans.count": ACADEMY_PLAN_IDS.length,
    "plans.currency": ACADEMY_PLAN_CURRENCY,
    "plans.annual_months": ANNUAL_MONTHS_CHARGED,
    "plans.tolerance_pct": PLAN_CATALOGUE.starter.capacity.athleteTolerancePct,
  };
  for (const plan of ACADEMY_PLAN_IDS as readonly AcademyPlanId[]) {
    const p = PLAN_CATALOGUE[plan];
    putPlan(table, plan, p);
    // The months a yearly period charges: one figure for every plan in the plan tables.
    table[`${plan}.annual_months`] = ANNUAL_MONTHS_CHARGED;
    for (const [id, def] of Object.entries(ADD_ONS)) {
      const n = includedOn(def.perPlan[plan] as Parameters<typeof includedOn>[0]);
      if (n !== undefined) table[`addon.${id}.${plan}.included`] = n;
    }
  }
  // The allowance an add-on brings whatever the plan (live streaming's minutes; code only).
  for (const [id, def] of Object.entries(ADD_ONS)) {
    const units = def.includedUnits ?? {};
    const stored = units["stream.minutes_stored"];
    const delivered = units["stream.minutes_delivered"];
    if (typeof stored === "number") table[`addon.${id}.includes.stream_stored`] = stored;
    if (typeof delivered === "number") table[`addon.${id}.includes.stream_delivered`] = delivered;
  }
  for (const [id, pack] of Object.entries(PACKS)) table[`pack.${id}.units`] = pack.units;
  for (const [id, pack] of Object.entries(SIDEKICK_PACKS)) table[`pack.${id}.units`] = pack.credits;
  for (const [id, pack] of Object.entries(VIDEO_PACKS)) {
    table[`pack.${id}.hours`] = pack.footageHours;
    table[`pack.${id}.videos`] = pack.videos;
  }
  for (const [key, meter] of Object.entries(METERS)) table[`meter.${key}.per`] = meter.per;
  const offer = FOUNDING_OFFER_DEFAULTS;
  table[`founding.${FOUNDING_OFFER_KEY}.max_grants`] = offer.maxGrants;
  table[`founding.${FOUNDING_OFFER_KEY}.lock_months`] = offer.lockMonths;
  table[`founding.${FOUNDING_OFFER_KEY}.notice_days`] = offer.noticeDays;
  return table;
}

/** `base` with the public catalogue's values laid over it, key by key (a key it lacks stays). */
export function overlayPlanCatalogue(
  base: PlanValueTable,
  c: PublicCatalogue | null,
): PlanValueTable {
  if (!c) return base;
  const table: PlanValueTable = { ...base };
  if (Number.isInteger(c.trial?.days)) table["trial.days"] = c.trial.days;
  if (Array.isArray(c.plans) && c.plans.length) table["plans.count"] = c.plans.length;
  for (const plan of c.plans ?? []) {
    putPlan(table, plan.id, plan);
    if (Number.isInteger(plan.annualMonthsCharged))
      table[`${plan.id}.annual_months`] = plan.annualMonthsCharged;
  }
  // The plan-wide figures are the first plan's (the plan tables hold one figure for every plan).
  const first = c.plans?.find((p) => p.id === "starter") ?? c.plans?.[0];
  if (first && Number.isInteger(first.annualMonthsCharged))
    table["plans.annual_months"] = first.annualMonthsCharged;
  if (first && Number.isFinite(first.capacity?.athleteTolerancePct))
    table["plans.tolerance_pct"] = first.capacity.athleteTolerancePct;
  for (const add of c.addOns ?? [])
    for (const [plan, on] of Object.entries(add.perPlan)) {
      const n = includedOn(on);
      if (n !== undefined) table[`addon.${add.id}.${plan}.included`] = n;
    }
  for (const p of c.packs ?? [])
    if (Number.isFinite(p.units)) table[`pack.${p.id}.units`] = p.units;
  for (const u of c.usage ?? []) if (Number.isFinite(u.per)) table[`meter.${u.key}.per`] = u.per;
  for (const o of c.foundingOffers ?? []) {
    table[`founding.${o.key}.max_grants`] = o.maxGrants;
    table[`founding.${o.key}.lock_months`] = o.lockMonths;
    table[`founding.${o.key}.notice_days`] = o.noticeDays;
  }
  return table;
}

let memo: PlanValueTable | null = null;

/** The table a render uses: the plan tables in code, with the public catalogue over it when it answered. */
export function planValueTable(catalogue: PublicCatalogue | null): PlanValueTable {
  memo ??= codePlanValues();
  return overlayPlanCatalogue(memo, catalogue);
}
