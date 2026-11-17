import { defineQuery } from "../../../../../../lib/kit/declaration";

/** Counts only, never who: the academy's owner / admin sees where members stop. */
export const onboardingAnalytics = defineQuery({
  key: "onboarding_analytics.get",
  doc: "Counts only, never who: the academy's owner / admin sees where members stop.",
  endpoint: { method: "GET", path: "/onboarding/analytics" },
  permission: "member",
  prepare: { file: "../services/run-handlers.service", export: "prepareAnalytics" },
  input: "AnalyticsRequest",
  output: "JourneyFunnelWire",
  typeImports: [{ from: "../../../../wire", names: ["AnalyticsRequest", "JourneyFunnelWire"] }],
  handler: { file: "../services/run-handlers.service", export: "analyticsHandler" },
});
