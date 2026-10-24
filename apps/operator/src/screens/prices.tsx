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
import { Facts, PageHeader, Section } from "@/ui";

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
      <PageHeader title={t("ops.prices.title")} />
      <p className="text-xs text-muted">{t("ops.prices.note")}</p>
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
                <div className="overflow-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="text-muted">
                        <th className="py-1 text-start font-medium" scope="col">
                          {t("ops.prices.currency")}
                        </th>
                        {ACADEMY_PLAN_IDS.map((p) => (
                          <th key={p} className="py-1 text-end font-medium" scope="col">
                            {ACADEMY_PLANS[p].name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {currencies.map(([currency, list]) => (
                        <tr key={currency} className="border-t border-separator">
                          <th className="py-1 text-start font-medium" scope="row">
                            {currency}
                          </th>
                          {ACADEMY_PLAN_IDS.map((p) => {
                            const minor = list[p];
                            return (
                              <td key={p} className="py-1 text-end tabular-nums">
                                {minor === undefined
                                  ? "—"
                                  : format.money({ amountMinor: minor, currency })}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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
