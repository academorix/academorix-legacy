/*
 * The first add-on manifests (ADR 0053 section 4): data only, nothing reads them at run time.
 * E-signatures are built in on every plan (D13), so they have none.
 *
 * `packages/academorix/cli/src/core/scripts/gen/addon-facts.script.mjs` and `packages/academorix/cli/src/core/check/functions/addon-manifest.function.mjs` read this file as
 * text, so keep each manifest to plain literals (no spreads, no computed values).
 */
import { defineAddOn, type AddOnManifest } from "./manifest";

export const ADD_ON_MANIFESTS: readonly AddOnManifest[] = [
  // Payroll lives inside finance and shares its database and journal (ADR 0049 section 5).
  defineAddOn({
    id: "payroll",
    kind: "add_on",
    entitlementKey: "payroll",
    minimumPlan: "starter",
    meters: [
      { meter: "payroll.employees", reportedBy: "an approved pay run counts the staff it pays" },
    ],
    entryPoints: {
      console: ["/finance/payroll"],
      mobile: [],
    },
    onDowngrade: { billing: "convert_to_paid", readOnlyDays: "undecided", exportOffered: true },
    onErase: { academy: "anonymises", account: "none", reportsOn: "tenant-erasure-handled" },
    services: [{ name: "finance", shared: true }],
  }),
  // Live streaming lives inside community, which is itself off in production (ADR 0049 section 5).
  defineAddOn({
    id: "live_streaming",
    kind: "add_on",
    entitlementKey: "live_streaming",
    minimumPlan: "pro",
    meters: [
      { meter: "stream.minutes_delivered", reportedBy: "the video provider's delivery report" },
      { meter: "stream.minutes_stored", reportedBy: "the video provider's storage report" },
    ],
    entryPoints: {
      console: ["/communication/community"],
      mobile: [],
    },
    onDowngrade: { billing: "end_at_period_end", readOnlyDays: "undecided", exportOffered: true },
    onErase: { academy: "deletes", account: "anonymises", reportsOn: "tenant-erasure-handled" },
    services: [{ name: "community", shared: true }],
  }),
  // Wearables has its own service and database: the reference for the standard.
  defineAddOn({
    id: "wearables",
    kind: "add_on",
    entitlementKey: "wearables",
    minimumPlan: "starter",
    meters: [
      {
        meter: "wearables.connected_athletes",
        reportedBy: "a guardian-consented Footbar connection counts one athlete",
      },
    ],
    entryPoints: {
      console: [
        "/development/team-load",
        "/development/suggestions",
        "/settings/integrations/footbar",
      ],
      mobile: [
        { persona: "coach", route: "/footbar/session/[id]" },
        { persona: "coach", route: "/footbar/sessions/[athleteId]" },
        { persona: "family", route: "/footbar/connect/[athleteId]" },
        { persona: "family", route: "/footbar/sessions/[athleteId]" },
      ],
    },
    onDowngrade: { billing: "convert_to_paid", readOnlyDays: "undecided", exportOffered: true },
    onErase: { academy: "deletes", account: "none", reportsOn: "tenant-erasure-handled" },
    services: [{ name: "wearables", shared: false }],
  }),
  // Planner has its own service and database (ACA-1332). It is included at no extra charge on every
  // plan from Starter up (ACA-1334): the catalogue holds it `included` and unpriced. The Planner has
  // no console or mobile route in the registry yet; its routes are added here with its first screen.
  defineAddOn({
    id: "planner",
    kind: "add_on",
    entitlementKey: "planner",
    minimumPlan: "starter",
    meters: [],
    entryPoints: {
      console: [],
      mobile: [],
    },
    onDowngrade: { billing: "end_at_period_end", readOnlyDays: "undecided", exportOffered: true },
    onErase: { academy: "deletes", account: "none", reportsOn: "tenant-erasure-handled" },
    services: [{ name: "planner", shared: false }],
  }),
];

export const ADD_ON_MANIFEST_IDS: readonly string[] = ADD_ON_MANIFESTS.map((m) => m.id);
