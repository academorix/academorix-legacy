import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ON_IDS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  athleteTolerance,
  CATALOGUE_CURRENCIES,
  cappedMonth,
  PLAN_CATALOGUE,
  nextPlan,
  priceBookVersionAt,
  quotableVersionAt,
  quotedPeriodMinor,
  rateMonth,
  yearMonths,
  type AcademyPlanId,
  type AddOnId,
  type CatalogueCurrency,
  type MonthUsage,
} from "@academorix/domain";
import { notify } from "@academorix/ui/web";
import { Button, Label, NumberField } from "@heroui/react";
import { useMemo, useState } from "react";

import {
  quote,
  quoteText,
  wholeCount,
  type AddOnTerms,
  type BillingPeriod,
  type Cadence,
} from "@/functions/calculator.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  Choice,
  Facts,
  MultiChoice,
  PageHeader,
  Section,
  StatusNote,
  SummaryTable,
} from "@/components/ui";

/*
 * Ops sales calculator (R1-32f, board `OpsCalculator`): what an academy would pay Academorix,
 * rated by the pricing catalogue's own rater (`cappedMonth` in `@academorix/domain`: the plan, athletes past
 * the tolerance, extra academies / branches / staff logins, add-ons, the best-price cap), the
 * same numbers the Price books screen shows. It has no discounts, tiers or rules of its own,
 * reads nothing from the server and writes nothing; "Copy quote" puts the same quote on the
 * clipboard as plain text for sales. The sorting into month / year lives in `lib/calculator.ts`.
 */

/** Capacity add-ons are the counts below, not choices. */
const CAPACITY_ADD_ONS: readonly AddOnId[] = ["extra_academy", "extra_branch", "extra_staff_login"];

function CountField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (v: number) => void;
}) {
  return (
    <NumberField
      className="w-full max-w-xs"
      minValue={min}
      value={value}
      onChange={(v) => onChange(wholeCount(v, min))}
    >
      <Label>{label}</Label>
      <NumberField.Group>
        <NumberField.DecrementButton />
        <NumberField.Input className="w-full" />
        <NumberField.IncrementButton />
      </NumberField.Group>
    </NumberField>
  );
}

export function CalculatorScreen() {
  const { t, format } = useI18n();
  const [currency, setCurrency] = useState<CatalogueCurrency>("AED");
  const [plan, setPlan] = useState<AcademyPlanId>("pro");
  const [period, setPeriod] = useState<BillingPeriod>("month");
  const [athletes, setAthletes] = useState(0);
  const [academies, setAcademies] = useState(1);
  const [branches, setBranches] = useState(1);
  const [staffLogins, setStaffLogins] = useState(1);
  const [held, setHeld] = useState<AddOnId[]>([]);
  const [units, setUnits] = useState<Partial<Record<AddOnId, number>>>({});

  const [now] = useState(() => new Date());

  // The add-ons this plan sells (by price) that Ops lists; the choice follows the plan. Add-ons
  // priced per event (identity and background checks) are not a monthly quantity: listed apart.
  const options = useMemo(
    () =>
      ADD_ON_IDS.filter(
        (id) =>
          !CAPACITY_ADD_ONS.includes(id) &&
          ADD_ONS[id].launchState !== "unlisted" &&
          ADD_ONS[id].billing !== "per_event" &&
          ADD_ONS[id].perPlan[plan].kind === "price",
      ),
    [plan],
  );
  const perEvent = useMemo(
    () =>
      ADD_ON_IDS.filter((id) => {
        const on = ADD_ONS[id].perPlan[plan];
        return (
          ADD_ONS[id].billing === "per_event" &&
          ADD_ONS[id].launchState !== "unlisted" &&
          on.kind === "price" &&
          on.perUnit !== undefined
        );
      }),
    [plan],
  );
  const selected = held.filter((id) => options.includes(id));

  const bill = useMemo(() => {
    const usage: MonthUsage = {
      athletesPeak: athletes,
      academies,
      branches,
      staffLogins,
      addOns: selected.map((id) => ({ id, units: units[id] ?? 0 })),
      meters: {},
    };
    const capped = cappedMonth(plan, usage, currency);
    // The best-price rule: when it fires the bill IS the next plan's (cappedMonth's adjustment is the
    // gap between the two whole monthly bills), so quote that plan with its own lines.
    const billedPlan = capped.lines.some((l) => l.key === "best_price_adjustment")
      ? (nextPlan(plan) ?? plan)
      : plan;
    // Lines and unavailable add-ons both come from the plan actually billed.
    const billed = billedPlan === plan ? capped : rateMonth(billedPlan, usage, currency);
    return {
      ...capped,
      billedPlan,
      lines: billed.lines,
      unavailable: billed.unavailable,
    };
  }, [plan, currency, athletes, academies, branches, staffLogins, selected, units]);

  // The plan's year is what the Price books screen shows (the Gulf book at the version checkouts quote).
  const planYearMinor = useMemo(() => {
    const version = (quotableVersionAt(now, "high", currency) ?? priceBookVersionAt(now)).version;
    return quotedPeriodMinor({ book: "high", version, currency }, bill.billedPlan, "year");
  }, [now, currency, bill.billedPlan]);

  const result = useMemo(() => {
    const addOns: Record<string, AddOnTerms> = {};
    for (const id of selected) {
      const def = ADD_ONS[id];
      const on = def.perPlan[bill.billedPlan];
      addOns[id] = {
        billing: def.billing,
        yearMonths: yearMonths(def),
        flatMinor: on.kind === "price" ? on.amount[currency] : 0,
        setupMinor: on.kind === "price" ? (on.setup?.[currency] ?? 0) : 0,
      };
    }
    return quote({
      lines: bill.lines,
      period,
      addOns,
      planYearMinor,
      annualMonths: ANNUAL_MONTHS_CHARGED,
    });
  }, [bill, period, selected, currency, planYearMinor]);

  const money = (amountMinor: number) => format.money({ amountMinor, currency });
  const catalogue = PLAN_CATALOGUE[plan];
  const planName = ACADEMY_PLANS[plan].name;
  const limit = (n: number | null) =>
    n === null ? t("ops.calculator.unlimited") : format.number(n);

  function itemLabel(key: string): string {
    if (key === "plan")
      return t("ops.calculator.line.plan", { plan: ACADEMY_PLANS[bill.billedPlan].name });
    if (key === "athletes") return t("ops.calculator.line.athletes");
    const [kind, id] = key.split(":") as [string, AddOnId, string?];
    const name = ADD_ONS[id]?.name ?? key;
    if (key.startsWith("setup:")) return t("ops.calculator.line.setup", { name });
    if (key.endsWith(":units")) return t("ops.calculator.line.units", { name });
    return kind === "add_on" ? name : key;
  }
  function cadenceLabel(c: Cadence): string {
    return c === "period"
      ? t(`ops.calculator.cadence.period.${period}`)
      : t(`ops.calculator.cadence.${c}`);
  }

  const from = catalogue.priceFrom ? `${t("ops.calculator.from")} ` : "";
  const totals = [
    { label: t(`ops.calculator.total.${period}`), value: `${from}${money(result.periodMinor)}` },
    ...(result.monthlyMinor > 0
      ? [{ label: t("ops.calculator.total.usage"), value: money(result.monthlyMinor) }]
      : []),
    ...(result.yearlyMinor > 0
      ? [{ label: t("ops.calculator.total.yearly"), value: money(result.yearlyMinor) }]
      : []),
    { label: t("ops.calculator.perYear"), value: money(result.perYearMinor) },
    { label: t("ops.calculator.perMonth"), value: money(result.perMonthMinor) },
    ...(result.onceMinor > 0
      ? [{ label: t("ops.calculator.total.once"), value: money(result.onceMinor) }]
      : []),
  ];

  async function copyQuote() {
    const text = quoteText({
      heading: t("ops.calculator.copyHeading", {
        plan: ACADEMY_PLANS[bill.billedPlan].name,
        period: t(`ops.calculator.period.${period}`),
        currency,
      }),
      usage: t("ops.calculator.copyUsage", {
        athletes: format.number(athletes),
        academies: format.number(academies),
        branches: format.number(branches),
        staff: format.number(staffLogins),
      }),
      rows: result.charges.map((c) => ({
        label: itemLabel(c.key),
        detail: cadenceLabel(c.cadence),
        value: money(c.amountMinor),
      })),
      totals,
      footnotes: [
        ...(catalogue.priceFrom ? [t("ops.calculator.fromNote")] : []),
        t("ops.calculator.copyFootnote"),
      ],
    });
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t("ops.calculator.copied"));
    } catch {
      notify.danger(t("ops.calculator.copyFailed"));
    }
  }

  const unavailable = bill.unavailable.map(
    (key) => ADD_ONS[key.replace("add_on:", "") as AddOnId]?.name ?? key,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Button
            aria-label={t("ops.calculator.copy")}
            isDisabled={result.charges.length === 0}
            size="sm"
            variant="secondary"
            onPress={() => void copyQuote()}
          >
            {t("ops.calculator.copy")}
          </Button>
        }
        description={t("ops.calculator.note")}
        title={t("ops.calculator.title")}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.calculator.inputs")}>
          <Choice
            label={t("ops.calculator.currency")}
            options={CATALOGUE_CURRENCIES.map((c) => ({ id: c, label: c }))}
            value={currency}
            onChange={setCurrency}
          />
          <Choice
            label={t("ops.calculator.plan")}
            options={ACADEMY_PLAN_IDS.map((id) => ({ id, label: ACADEMY_PLANS[id].name }))}
            value={plan}
            onChange={setPlan}
          />
          <Choice
            label={t("ops.calculator.period")}
            options={[
              { id: "month" as const, label: t("ops.calculator.period.month") },
              { id: "year" as const, label: t("ops.calculator.period.year") },
            ]}
            value={period}
            onChange={setPeriod}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <CountField
              label={t("ops.calculator.athletes")}
              min={0}
              value={athletes}
              onChange={setAthletes}
            />
            <CountField
              label={t("ops.calculator.academies")}
              min={1}
              value={academies}
              onChange={setAcademies}
            />
            <CountField
              label={t("ops.calculator.branches")}
              min={1}
              value={branches}
              onChange={setBranches}
            />
            <CountField
              label={t("ops.calculator.staffLogins")}
              min={1}
              value={staffLogins}
              onChange={setStaffLogins}
            />
          </div>
          {options.length > 0 ? (
            <div className="space-y-3">
              <MultiChoice
                label={t("ops.calculator.addOns")}
                options={options.map((id) => ({
                  id,
                  label:
                    ADD_ONS[id].launchState === "live"
                      ? ADD_ONS[id].name
                      : t("ops.calculator.addOnSoon", { name: ADD_ONS[id].name }),
                }))}
                value={selected}
                onChange={setHeld}
              />
              <p className="text-xs text-muted">{t("ops.calculator.addOnsNote")}</p>
              {selected
                .filter((id) => {
                  const on = ADD_ONS[id].perPlan[plan];
                  return on.kind === "price" && on.perUnit;
                })
                .map((id) => (
                  <CountField
                    key={id}
                    label={t("ops.calculator.units", { name: ADD_ONS[id].name })}
                    min={0}
                    value={units[id] ?? 0}
                    onChange={(v) => setUnits((prev) => ({ ...prev, [id]: v }))}
                  />
                ))}
            </div>
          ) : null}
          {perEvent.length > 0 ? (
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("ops.calculator.perEvent")}</p>
              <Facts
                single
                items={perEvent.map((id) => {
                  const on = ADD_ONS[id].perPlan[plan];
                  return {
                    label: ADD_ONS[id].name,
                    value: t("ops.calculator.each", {
                      price: money(on.kind === "price" && on.perUnit ? on.perUnit[currency] : 0),
                    }),
                  };
                })}
              />
              <p className="text-xs text-muted">{t("ops.calculator.perEventNote")}</p>
            </div>
          ) : null}
        </Section>
        <div className="space-y-4">
          <Section title={t("ops.calculator.quote")}>
            {unavailable.length > 0 ? (
              <StatusNote
                body={unavailable.join(", ")}
                status="warning"
                title={t("ops.calculator.unavailable", {
                  plan: ACADEMY_PLANS[bill.billedPlan].name,
                })}
              />
            ) : null}
            {bill.billedPlan !== plan ? (
              <StatusNote
                body={t("ops.calculator.bestPriceBody", {
                  plan: ACADEMY_PLANS[bill.billedPlan].name,
                  own: planName,
                })}
                status="accent"
                title={t("ops.calculator.bestPrice", {
                  plan: ACADEMY_PLANS[bill.billedPlan].name,
                })}
              />
            ) : null}
            {bill.opsFlag ? (
              <StatusNote
                body={t("ops.calculator.opsFlagBody", {
                  plan: ACADEMY_PLANS[bill.opsFlag.cheaperPlan].name,
                  amount: money(bill.opsFlag.totalMinor),
                })}
                status="accent"
                title={t("ops.calculator.opsFlag")}
              />
            ) : null}
            <SummaryTable
              caption={t("ops.calculator.quote")}
              columns={[
                {
                  id: "item",
                  header: t("ops.calculator.col.item"),
                  cell: (c) => itemLabel(c.key),
                },
                {
                  id: "cadence",
                  header: t("ops.calculator.col.charged"),
                  cell: (c) => cadenceLabel(c.cadence),
                },
                {
                  id: "amount",
                  header: t("ops.calculator.col.amount"),
                  align: "end",
                  cell: (c) => money(c.amountMinor),
                },
              ]}
              getRowId={(c) => c.key}
              minWidth={420}
              rows={result.charges}
            />
            <Facts
              single
              items={totals.map((row, index) => ({
                label: row.label,
                value:
                  index === 0 ? (
                    <span className="font-heading text-lg font-bold">{row.value}</span>
                  ) : (
                    row.value
                  ),
              }))}
            />
            {catalogue.priceFrom ? (
              <p className="text-xs text-muted">{t("ops.calculator.fromNote")}</p>
            ) : null}
          </Section>
          <Section title={t("ops.calculator.included", { plan: planName })}>
            <Facts
              single
              items={[
                {
                  label: t("ops.calculator.athletes"),
                  value: t("ops.calculator.athletesFree", {
                    count: format.number(athleteTolerance(plan)),
                  }),
                },
                {
                  label: t("ops.calculator.academies"),
                  value: limit(catalogue.capacity.academies),
                },
                { label: t("ops.calculator.branches"), value: limit(catalogue.capacity.branches) },
                {
                  label: t("ops.calculator.staffLogins"),
                  value: limit(catalogue.capacity.staffLogins),
                },
              ]}
            />
          </Section>
        </div>
      </div>
    </div>
  );
}
