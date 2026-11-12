import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  AI_TOP_UP_PACKS,
  ANNUAL_MONTHS_CHARGED,
  MARKET_CURRENCY,
  PRICE_BOOK_IDS,
  PRICE_BOOK_MARKETS,
  PRICE_BOOK_VERSIONS,
  priceBookVersionAt,
  TRIAL_DAYS,
} from "@academorix/domain";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { Facts, PageHeader, Section, SummaryTable, type SummaryColumn } from "@/ui";

/*
 * Price books (ACA-505, row 20.17): what academies pay Academorix, per regional book and
 * currency, as authored in `@academorix/domain` (versioned, grandfathered: a published version is
 * never edited — a new version ships in a reviewed release). Read-only here on purpose.
 */
export function PricesScreen() {
  const { t, format } = useI18n();
  const [current] = useState(() => priceBookVersionAt(new Date()));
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
          const currencies = Object.entries(current.books[book]);
          return (
            <div key={book} className="space-y-1">
              <h3 className="text-sm font-semibold">{t(`ops.prices.book.${book}`)}</h3>
              {currencies.length === 0 ? (
                <p className="text-sm text-muted">{t("ops.prices.unauthored")}</p>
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
                  ]}
                  getRowId={([currency]) => currency}
                  rows={currencies}
                />
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted">{t("ops.prices.monthly")}</p>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.prices.markets")}>
          <Facts
            items={markets.map(([country, book]) => ({
              label: country,
              value: `${t(`ops.prices.book.${book}`)} · ${MARKET_CURRENCY[country] ?? "—"}`,
            }))}
          />
          <p className="text-xs text-muted">{t("ops.prices.marketsNote")}</p>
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
      <Section title={t("ops.prices.history")}>
        <ol className="space-y-1 text-sm">
          {[...PRICE_BOOK_VERSIONS].reverse().map((v) => (
            <li key={v.version}>
              {t("ops.prices.versionLine", {
                version: v.version,
                date: format.date(v.effectiveFrom),
              })}
              {v.version === current.version ? (
                <span className="ms-2 text-xs text-success">{t("ops.prices.inUse")}</span>
              ) : null}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
