import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ON_IDS,
  ADD_ONS,
  AI_TOP_UP_PACKS,
  ANNUAL_MONTHS_CHARGED,
  METER_KEYS,
  METERS,
  minimumPlanFindings,
  PLAN_CATALOGUE,
  PRICING_CATALOGUE_VERSION,
  athleteTolerance,
  type AddOnId,
  type MeterKey,
  type MinimumPlanFinding,
  MARKET_CURRENCY,
  PRICE_BOOK_IDS,
  PRICE_BOOK_MARKETS,
  PRICE_BOOK_VERSIONS,
  priceBookVersionAt,
  quotableVersionAt,
  quotedPeriodMinor,
  SELF_SERVE_PLANS,
  TRIAL_DAYS,
} from "@academorix/domain";
import { useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { Facts, PageHeader, Section, SummaryTable, type SummaryColumn } from "@/components/ui";

/*
 * Price books (ACA-505, row 20.17): what academies pay Academorix, per regional book and
 * currency, as authored in `@academorix/domain` (versioned, grandfathered: a published version is
 * never edited — a new version ships in a reviewed release). Read-only here on purpose. Below
 * them, the pricing catalogue of D1–D29 (2026-11-15): plan allowances, add-ons by plan and usage
 * prices, in AED (SAR uses the same digits; USD in the catalogue). The Ops editor is D28's.
 */
export function PricesScreen() {
  const { t, format } = useI18n();
  const aed = (minor: number) => format.money({ amountMinor: minor, currency: "AED" });
  const addOnCell = (id: AddOnId, plan: (typeof ACADEMY_PLAN_IDS)[number]) => {
    const on = ADD_ONS[id].perPlan[plan];
    if (on.kind === "included")
      return on.quantity === undefined
        ? t("ops.prices.included")
        : t("ops.prices.includedUnits", { count: on.quantity });
    if (on.kind === "not_sold") return "—";
    if (on.kind === "contract") return t("ops.prices.contract");
    const parts = [on.amount.AED > 0 ? aed(on.amount.AED) : null];
    if (on.perUnit) parts.push(t("ops.prices.perUnit", { price: aed(on.perUnit.AED) }));
    if (on.setup) parts.push(t("ops.prices.setup", { price: aed(on.setup.AED) }));
    return parts.filter(Boolean).join(" · ");
  };
  const meters = METER_KEYS.filter((k) => METERS[k].overage !== null);
  // Stacking governance (ACA-769): gated add-ons whose minimum plan is not one step below the plan
  // that includes them. Findings for Ops, not errors: the owner's prices stand.
  const findings = minimumPlanFindings();
  const addOns = ADD_ON_IDS.filter((id) => ADD_ONS[id].launchState !== "unlisted");
  const [now] = useState(() => new Date());
  const current = priceBookVersionAt(now);
  const markets = Object.entries(PRICE_BOOK_MARKETS);
  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.prices.note")} title={t("ops.prices.title")} />
      <Section title={t("ops.prices.current", { version: current.version })}>
        <Facts
          items={[
            { label: t("ops.prices.effectiveFrom"), value: format.date(current.effectiveFrom) },
            { label: t("ops.prices.trialDays"), value: format.number(TRIAL_DAYS) },
            { label: t("ops.prices.annualMonths"), value: format.number(ANNUAL_MONTHS_CHARGED) },
          ]}
        />
        {PRICE_BOOK_IDS.map((book) => {
          // Each currency at the version checkouts quote it on (GULF_V4_CONFIRMED: an unconfirmed
          // currency still quotes the version before, and says so).
          const currencies = Object.keys(current.books[book]).map((currency) => {
            const inUse = quotableVersionAt(now, book, currency) ?? current;
            return [currency, inUse.books[book][currency] ?? {}, inUse.version] as const;
          });
          return (
            <div key={book} className="space-y-1">
              <h3 className="type-small font-semibold">{t(`ops.prices.book.${book}`)}</h3>
              {currencies.length === 0 ? (
                <p className="type-small text-muted">{t("ops.prices.unauthored")}</p>
              ) : (
                <SummaryTable
                  caption={t(`ops.prices.book.${book}`)}
                  columns={[
                    {
                      id: "currency",
                      header: t("ops.prices.currency"),
                      cell: ([currency]) => currency,
                    },
                    ...ACADEMY_PLAN_IDS.map((p): SummaryColumn<(typeof currencies)[number]> => ({
                      id: p,
                      header: ACADEMY_PLANS[p].name,
                      align: "end",
                      cell: ([currency, list]) => {
                        const minor = list[p];
                        return minor === undefined
                          ? "—"
                          : format.money({ amountMinor: minor, currency });
                      },
                    })),
                    // What checkouts charge for a year: ten months for twelve, rounded down to a
                    // whole unit, or an owner-set yearly price (quotedPeriodMinor).
                    ...SELF_SERVE_PLANS.map((p): SummaryColumn<(typeof currencies)[number]> => ({
                      id: `${p}-year`,
                      header: t("ops.prices.yearHeader", { plan: ACADEMY_PLANS[p].name }),
                      align: "end",
                      cell: ([currency, , version]) => {
                        const minor = quotedPeriodMinor({ book, version, currency }, p, "year");
                        return minor === null
                          ? "—"
                          : format.money({ amountMinor: minor, currency });
                      },
                    })),
                    {
                      id: "status",
                      header: t("ops.prices.status"),
                      cell: ([, , version]) =>
                        version === current.version
                          ? t("ops.prices.inUseVersion", { version })
                          : t("ops.prices.unconfirmed", { version, next: current.version }),
                    },
                  ]}
                  getRowId={([currency]) => currency}
                  minWidth={980}
                  rows={currencies}
                />
              )}
            </div>
          );
        })}
        <p className="type-caption text-muted">{t("ops.prices.monthly")}</p>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.prices.markets")}>
          <Facts
            items={markets.map(([country, book]) => ({
              label: country,
              value: `${t(`ops.prices.book.${book}`)} · ${MARKET_CURRENCY[country] ?? "—"}`,
            }))}
          />
          <p className="type-caption text-muted">{t("ops.prices.marketsNote")}</p>
        </Section>
        <Section title={t("ops.prices.topUps")}>
          <Facts
            items={Object.values(AI_TOP_UP_PACKS).map((p) => ({
              label: t("ops.prices.credits", { count: p.credits }),
              value: Object.entries(p.prices)
                .map(([currency, minor]) => format.money({ amountMinor: minor, currency }))
                .join(" · "),
            }))}
          />
        </Section>
      </div>
      <Section title={t("ops.prices.catalogue", { version: PRICING_CATALOGUE_VERSION })}>
        <SummaryTable
          caption={t("ops.prices.allowances")}
          columns={[
            {
              id: "what",
              header: t("ops.prices.allowances"),
              cell: ([label]: readonly [
                string,
                (p: (typeof ACADEMY_PLAN_IDS)[number]) => string,
              ]) => label,
            },
            ...ACADEMY_PLAN_IDS.map(
              (
                p,
              ): SummaryColumn<
                readonly [string, (p: (typeof ACADEMY_PLAN_IDS)[number]) => string]
              > => ({
                id: p,
                header: ACADEMY_PLANS[p].name,
                align: "end",
                cell: ([, value]) => value(p),
              }),
            ),
          ]}
          getRowId={([label]) => label}
          rows={[
            [
              t("ops.prices.row.athletes"),
              (p) =>
                `${format.number(PLAN_CATALOGUE[p].capacity.athletes)} (${format.number(athleteTolerance(p))}) · ${aed(PLAN_CATALOGUE[p].athleteOverage.AED)}`,
            ],
            [
              t("ops.prices.row.academies"),
              (p) => format.number(PLAN_CATALOGUE[p].capacity.academies),
            ],
            [
              t("ops.prices.row.aiCredits"),
              (p) => format.number(PLAN_CATALOGUE[p].allowances["ai.credits"]),
            ],
            [
              t("ops.prices.row.storageGb"),
              (p) => format.number(PLAN_CATALOGUE[p].allowances["storage.gb_month"]),
            ],
            [
              t("ops.prices.row.videoHours"),
              (p) => format.number(PLAN_CATALOGUE[p].allowances["video.footage_minutes"] / 60),
            ],
            [t("ops.prices.row.sms"), (p) => format.number(PLAN_CATALOGUE[p].allowances.sms)],
            [
              t("ops.prices.row.whatsapp"),
              (p) => format.number(PLAN_CATALOGUE[p].allowances.whatsapp),
            ],
            [
              t("ops.prices.row.email"),
              (p) => format.number(PLAN_CATALOGUE[p].allowances["email.bulk"]),
            ],
            [
              t("ops.prices.row.payFee"),
              (p) => `${format.number(PLAN_CATALOGUE[p].payFeeBps / 100)} %`,
            ],
          ]}
        />
        <p className="type-caption text-muted">{t("ops.prices.allowancesNote")}</p>
        <SummaryTable
          caption={t("ops.prices.addOns")}
          columns={[
            {
              id: "addOn",
              header: t("ops.prices.addOns"),
              cell: (id: AddOnId) => ADD_ONS[id].name,
            },
            ...ACADEMY_PLAN_IDS.map((p): SummaryColumn<AddOnId> => ({
              id: p,
              header: ACADEMY_PLANS[p].name,
              align: "end",
              cell: (id) => addOnCell(id, p),
            })),
          ]}
          getRowId={(id) => id}
          minWidth={760}
          rows={addOns}
        />
        <p className="type-caption text-muted">{t("ops.prices.notOnSale")}</p>
        {findings.length === 0 ? (
          <p className="type-small text-muted">{t("ops.prices.stacking.none")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.prices.stacking.title")}
            columns={[
              {
                id: "addOn",
                header: t("ops.prices.stacking.col.addOn"),
                cell: (f: MinimumPlanFinding) => ADD_ONS[f.addOn].name,
              },
              {
                id: "minimum",
                header: t("ops.prices.stacking.col.minimum"),
                cell: (f) => ACADEMY_PLANS[f.minimumPlan].name,
              },
              {
                id: "includedFrom",
                header: t("ops.prices.stacking.col.includedFrom"),
                cell: (f) => ACADEMY_PLANS[f.includedFrom].name,
              },
              {
                id: "finding",
                header: t("ops.prices.stacking.col.finding"),
                cell: (f) => t(`ops.prices.stacking.kind.${f.kind}`),
              },
            ]}
            getRowId={(f) => f.addOn}
            minWidth={640}
            rows={findings}
          />
        )}
        <p className="type-caption text-muted">{t("ops.prices.stacking.note")}</p>
        <SummaryTable
          caption={t("ops.prices.usage")}
          columns={[
            {
              id: "meter",
              header: t("ops.prices.usage"),
              cell: (k: MeterKey) =>
                METERS[k].per === 1
                  ? METERS[k].unit
                  : t("ops.prices.perUnits", { count: METERS[k].per, unit: METERS[k].unit }),
            },
            ...(["AED", "SAR", "USD"] as const).map((currency): SummaryColumn<MeterKey> => ({
              id: currency,
              header: currency,
              align: "end",
              cell: (k) =>
                format.money({ amountMinor: METERS[k].overage?.[currency] ?? 0, currency }),
            })),
          ]}
          getRowId={(k) => k}
          rows={meters}
        />
        <p className="type-caption text-muted">{t("ops.prices.usageNote")}</p>
      </Section>
      <Section title={t("ops.prices.history")}>
        <ol className="space-y-1 type-small">
          {[...PRICE_BOOK_VERSIONS].reverse().map((v) => (
            <li key={v.version}>
              {t("ops.prices.versionLine", {
                version: v.version,
                date: format.date(v.effectiveFrom),
              })}
              {v.version === current.version ? (
                <span className="ms-2 type-caption text-success">{t("ops.prices.inUse")}</span>
              ) : null}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
