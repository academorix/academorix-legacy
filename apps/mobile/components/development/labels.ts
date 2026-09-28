import type { NormBand, TrendDirection } from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";

/** Norm band → pill tone (colour is never the only signal: the label says it too). */
export const BAND_TONE: Record<NormBand, Tone> = {
  excellent: "success",
  above: "accent",
  average: "neutral",
  below: "warning",
  well_below: "danger",
};

export const TREND_LABEL: Record<TrendDirection, string> = {
  improving: "Improving",
  steady: "Steady",
  declining: "Dipping",
  insufficient: "First results",
};

export const TREND_TONE: Record<TrendDirection, Tone> = {
  improving: "success",
  steady: "neutral",
  declining: "warning",
  insufficient: "neutral",
};
