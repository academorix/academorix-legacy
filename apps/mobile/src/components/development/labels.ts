import type { NormBand, TrendDirection } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { Tone } from "@/src/components/ui/pill";

/** Norm band → pill tone (colour is never the only signal: the label says it too). */
export const BAND_TONE: Record<NormBand, Tone> = {
  excellent: "success",
  above: "accent",
  average: "neutral",
  below: "warning",
  well_below: "danger",
};

/** Trend direction → catalog key. */
export const TREND_LABEL: Record<TrendDirection, AcademorixMessageKey> = {
  improving: "mobile.development.trend.improving",
  steady: "mobile.development.trend.steady",
  declining: "mobile.development.trend.declining",
  insufficient: "mobile.development.trend.insufficient",
};

/** Norm band → catalog key. */
export const BAND_LABEL: Record<NormBand, AcademorixMessageKey> = {
  excellent: "mobile.development.card.band.excellent",
  above: "mobile.development.card.band.above",
  average: "mobile.development.card.band.average",
  below: "mobile.development.card.band.below",
  well_below: "mobile.development.card.band.wellBelow",
};

export const TREND_TONE: Record<TrendDirection, Tone> = {
  improving: "success",
  steady: "neutral",
  declining: "warning",
  insufficient: "neutral",
};
