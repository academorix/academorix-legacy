import type { Metric } from "@academorix/api";
import { currencyExponent } from "@academorix/domain";
import { useMemo } from "react";

import { useI18n } from "../i18n";

/*
 * Number formatting for the analytics kit — always through the console's i18n formatters
 * (locale, the person's digits choice, the domain's money rules), never a bare Intl call.
 */

/** How a figure reads: a count, a 0–1 rate, or money in integer minor units. */
export type MetricKind = "count" | "percent" | "money";

/** Which way is good: overdue going up is bad, attendance going up is good. */
export type GoodWhen = "up" | "down" | "neither";

export interface MetricDelta {
  /** Signed, formatted ("+3 pts", "−12%"). */
  text: string;
  /** The arrow: which way the figure moved. */
  direction: "up" | "down" | "flat";
  /** The colour: better, worse or neutral — independent of the arrow. */
  tone: "up" | "down" | "neutral";
}

export function useMetricFormat() {
  const { format, t } = useI18n();
  return useMemo(() => {
    /**
     * `whole`: KPI tiles drop the minor units ("AED 41,047"); tables and tooltips keep them.
     * `bare`: money without its currency ("41,047"), for a tile that sets the code beside the
     * figure as its prefix (`MetricKpi currencyPrefix`).
     */
    const value = (
      v: number | null | undefined,
      kind: MetricKind = "count",
      currency?: string,
      opts: { whole?: boolean; bare?: boolean } = {},
    ) => {
      if (v === null || v === undefined || Number.isNaN(v)) return "—";
      if (kind === "percent") return format.percent(v);
      if (kind === "money" && currency) {
        if (opts.bare) {
          const exponent = opts.whole ? 0 : currencyExponent(currency);
          return format.number(v / 10 ** currencyExponent(currency), {
            minimumFractionDigits: exponent,
            maximumFractionDigits: exponent,
          });
        }
        if (!opts.whole) return format.money({ amountMinor: Math.round(v), currency });
        return format.number(v / 10 ** currencyExponent(currency), {
          style: "currency",
          currency,
          maximumFractionDigits: 0,
        });
      }
      return format.number(v, { maximumFractionDigits: 0 });
    };

    /** Compact money / counts for chart axes ("12K"). */
    const axis = (v: number, kind: MetricKind = "count", currency?: string) => {
      if (kind === "percent") return format.percent(v);
      const major = kind === "money" && currency ? v / 10 ** currencyExponent(currency) : v;
      return format.number(major, { notation: "compact", maximumFractionDigits: 1 });
    };

    const delta = (
      m: Pick<Metric, "value" | "previous"> | null | undefined,
      kind: MetricKind = "count",
      goodWhen: GoodWhen = "up",
    ): MetricDelta | null => {
      if (!m || m.value === null || m.previous === null) return null;
      let diff: number;
      let text: string;
      if (kind === "percent") {
        diff = Math.round((m.value - m.previous) * 100);
        text = t("console.analytics.delta.points", {
          value: format.number(diff, { signDisplay: "exceptZero" }),
        });
      } else {
        if (!m.previous) return null; // a change from nothing has no meaningful percentage
        const rel = (m.value - m.previous) / Math.abs(m.previous);
        diff = Math.round(rel * 100);
        text = format.percent(rel, { signDisplay: "exceptZero", maximumFractionDigits: 0 });
      }
      const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
      const tone =
        direction === "flat" || goodWhen === "neither"
          ? "neutral"
          : (direction === "up") === (goodWhen === "up")
            ? "up"
            : "down";
      return { text, direction, tone };
    };

    return { value, axis, delta, locale: format.locale };
  }, [format, t]);
}
