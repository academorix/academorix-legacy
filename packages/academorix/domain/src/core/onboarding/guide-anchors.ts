import type { UiApp, UiDrawerKind, UiRouteId } from "../ui/ui-routes";

/*
 * Guide anchors (plan ai-full-scope §15, ADR 0037 addendum): stable names on key controls, set in
 * the shared wrappers (`guideId="invoices.sendReminder"` on the console's Button / page header /
 * drawer header / tabs / table rows / fields; `guideId` → `testID` / `nativeID` on mobile). The
 * Sidekick never reads the page's markup: it composes guides from the manifest that
 * `packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs` builds from these definitions, the anchors it finds in
 * the apps' code and the route registry (`generated/guide-manifest.ts`). An anchor defined here
 * but placed in no app is left out of the manifest, so no guide can point at it; an anchor placed
 * in code but not defined here fails the generator.
 *
 * - route       the page it lives on (null: the app's header / chrome, on every page)
 * - label       its name for people (i18n key; also what spotlight announces)
 * - drawer/tab  the drawer and tab it sits in, when it is not on the page itself
 * - permission  the IAM permission a person needs for the step (the server drops it otherwise)
 * - write       the control changes something (send, save, pay …): a guide step on it always
 *               waits for the person's own press, and the AI never presses it (ADR 0037 "never")
 */

export interface GuideAnchorDef {
  route: UiRouteId | null;
  label: string;
  drawer?: UiDrawerKind;
  tab?: string;
  permission?: string;
  write?: boolean;
}

export const GUIDE_ANCHOR_DEFS = {
  // --- console header (the welcome tour walks past these) -----------------------------------
  "header.scopeSwitcher": { route: null, label: "console.guides.anchor.scopeSwitcher" },
  "header.search": { route: null, label: "console.guides.anchor.search" },
  "header.help": { route: null, label: "console.guides.anchor.help" },
  "header.assistant": { route: null, label: "console.guides.anchor.assistant" },
  // --- console pages -------------------------------------------------------------------------
  "setup.goLive": {
    route: "home",
    label: "console.guides.anchor.goLive",
    permission: "settings.tenant.edit",
    write: true,
  },
  "teams.new": {
    route: "teams.list",
    label: "console.guides.anchor.newTeam",
    permission: "teams.create",
  },
  "staff.invite": {
    route: "people.staff",
    label: "console.guides.anchor.inviteStaff",
    permission: "iam.grants.manage",
  },
  "athletes.new": {
    route: "people.athletes",
    label: "console.guides.anchor.newAthlete",
    permission: "athletes.create",
  },
  "schedule.newSession": {
    route: "schedule.calendar",
    label: "console.guides.anchor.newSession",
    permission: "events.manage",
  },
  "invoices.new": {
    route: "finance.invoices",
    label: "console.guides.anchor.newInvoice",
    permission: "finance.manage",
  },
  "invoices.statusFilter": {
    route: "finance.invoices",
    label: "console.guides.anchor.invoiceStatus",
    permission: "finance.manage",
  },
  "invoices.row": {
    route: "finance.invoices",
    label: "console.guides.anchor.invoiceRow",
    permission: "finance.manage",
  },
  "invoices.sendReminder": {
    route: "finance.invoices",
    label: "console.guides.anchor.sendReminder",
    drawer: "invoice",
    permission: "finance.manage",
    write: true,
  },
  "sidekick.permissions": {
    route: null,
    label: "console.guides.anchor.aiPermissions",
    drawer: "sidekick_settings",
    tab: "permissions",
  },
  // --- mobile --------------------------------------------------------------------------------
  "tours.welcome": { route: "tours", label: "mobile.guides.anchor.welcome" },
  "tours.list": { route: "tours", label: "mobile.guides.anchor.tours" },
} as const satisfies Record<string, GuideAnchorDef>;

export type GuideAnchorDefId = keyof typeof GUIDE_ANCHOR_DEFS;

/** The anchor every console sidebar entry carries for a registered route: `nav.<route id>`. */
export const navAnchor = (route: UiRouteId) => `nav.${route}` as const;

/** One manifest row (generated/guide-manifest.ts). */
export interface GuideManifestEntry {
  route: UiRouteId | null;
  label: string;
  drawer?: UiDrawerKind;
  tab?: string;
  permission?: string;
  write: boolean;
  /** The apps whose code places this anchor. */
  apps: readonly UiApp[];
}
