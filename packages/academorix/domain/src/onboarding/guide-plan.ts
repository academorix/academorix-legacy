import { z } from "../core/zod";

import { GUIDE_MANIFEST } from "../generated/guide-manifest";
import type { GuideManifestEntry } from "./guide-anchors";
import { GUIDE_ANCHOR_ID } from "../ui/ui-actions";
import { UI_ROUTE_IDS, UI_ROUTES, type UiApp, type UiRouteId } from "../ui/ui-routes";

/*
 * AI guides (plan ai-full-scope §15, ADR 0037 addendum). The agent's `compose_guide` tool returns
 * a plan of steps that name manifest anchors and registered routes only:
 *
 * - navigate          go to a named route
 * - spotlight         highlight an anchor with a short line ("This is where reminders go out")
 * - wait_for_action   highlight an anchor and wait for the person's own press before going on
 *
 * `planGuide` (pure, shared by the server and the CI check on saved guides) keeps only what the
 * person can follow: unknown anchors and routes are dropped, a step whose anchor needs a
 * permission the person lacks is dropped, a step on a write control always becomes
 * wait_for_action (the AI never presses it), and a step for another app is dropped. One guide
 * player in each app plays the result (the welcome tour, stories and coach marks use it too).
 */

export const GUIDE_MAX_STEPS = 8;
export const GUIDE_TEXT_MAX = 160;
export const GUIDE_TITLE_MAX = 80;

export const GUIDE_STEP_KINDS = ["navigate", "spotlight", "wait_for_action"] as const;
export type GuideStepKind = (typeof GUIDE_STEP_KINDS)[number];

const Anchor = z.string().check(z.regex(GUIDE_ANCHOR_ID));
const Text = z.string().check(z.trim(), z.minLength(1), z.maxLength(GUIDE_TEXT_MAX));

export const GuideStepInput = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("navigate"),
    route: z.enum(UI_ROUTE_IDS as [string, ...string[]]),
  }),
  z.strictObject({ kind: z.literal("spotlight"), anchor: Anchor, text: Text }),
  z.strictObject({ kind: z.literal("wait_for_action"), anchor: Anchor, text: Text }),
]);
export type GuideStepInput = z.output<typeof GuideStepInput>;

/** What the model writes for `compose_guide`. */
export const ComposeGuideInput = z.strictObject({
  title: z.string().check(z.trim(), z.minLength(3), z.maxLength(GUIDE_TITLE_MAX)),
  steps: z.array(GuideStepInput).check(z.minLength(1), z.maxLength(GUIDE_MAX_STEPS)),
});
export type ComposeGuideInput = z.output<typeof ComposeGuideInput>;

/** One step the player runs (resolved from the manifest; never the page's markup). */
export interface GuideStep {
  kind: GuideStepKind;
  /** navigate: the route; spotlight / wait_for_action: the anchor's route (null = header). */
  route: UiRouteId | null;
  anchor?: string;
  /** The anchor's name for people (i18n key) — what the player announces. */
  labelKey?: string;
  drawer?: string;
  tab?: string;
  /** The model's line for this step (checked like any answer text). */
  text?: string;
}

/** A guide block: the steps the player runs, in order. */
export interface GuidePlan {
  title: string;
  steps: GuideStep[];
}

export type GuideDropReason = "unknown_anchor" | "unknown_route" | "permission" | "other_app";

export interface PlanGuideOptions {
  /** Whether the person holds an IAM permission (the server's `can`, as the caller). */
  can(permission: string): boolean;
  /** The app the guide is for; steps that exist only in the other app are dropped. */
  app?: UiApp | null;
  manifest?: Readonly<Record<string, GuideManifestEntry>>;
}

/** The followable plan, and what was dropped (counts only reach the model). */
export function planGuide(
  input: ComposeGuideInput,
  opts: PlanGuideOptions,
): { plan: GuidePlan; dropped: { index: number; reason: GuideDropReason }[] } {
  const manifest = opts.manifest ?? GUIDE_MANIFEST;
  const steps: GuideStep[] = [];
  const dropped: { index: number; reason: GuideDropReason }[] = [];
  input.steps.slice(0, GUIDE_MAX_STEPS).forEach((s, index) => {
    if (s.kind === "navigate") {
      const route = s.route as UiRouteId;
      if (!Object.hasOwn(UI_ROUTES, route)) return dropped.push({ index, reason: "unknown_route" });
      if (opts.app && !(UI_ROUTES[route].apps as readonly UiApp[]).includes(opts.app))
        return dropped.push({ index, reason: "other_app" });
      // Two navigates in a row: the second wins (the screen doesn't jump around).
      if (steps.at(-1)?.kind === "navigate") steps.pop();
      steps.push({ kind: "navigate", route });
      return;
    }
    const entry = Object.hasOwn(manifest, s.anchor) ? manifest[s.anchor] : undefined;
    if (!entry) return dropped.push({ index, reason: "unknown_anchor" });
    if (opts.app && !entry.apps.includes(opts.app))
      return dropped.push({ index, reason: "other_app" });
    if (entry.permission && !opts.can(entry.permission))
      return dropped.push({ index, reason: "permission" });
    steps.push({
      // A write control waits for the person's own press, whatever the model asked for.
      kind: entry.write ? "wait_for_action" : s.kind,
      route: entry.route,
      anchor: s.anchor,
      labelKey: entry.label,
      ...(entry.drawer ? { drawer: entry.drawer } : {}),
      ...(entry.tab ? { tab: entry.tab } : {}),
      text: s.text,
    });
  });
  // A trailing navigate with nothing to show is kept: "take me there" is a guide too.
  return { plan: { title: input.title, steps }, dropped };
}

/** The anchors a stored guide names (the CI check: each must still be in the manifest). */
export const guideAnchors = (plan: Pick<GuidePlan, "steps">): string[] =>
  plan.steps.flatMap((s) => (s.anchor ? [s.anchor] : []));

/** Anchors a stored guide names that the manifest no longer has. */
export const missingAnchors = (
  plan: Pick<GuidePlan, "steps">,
  manifest: Readonly<Record<string, GuideManifestEntry>> = GUIDE_MANIFEST,
): string[] => guideAnchors(plan).filter((a) => !Object.hasOwn(manifest, a));

/** A stored / wire guide step, validated (the player never trusts a shape it didn't check). */
export const GuideStepWire = z.strictObject({
  kind: z.enum(GUIDE_STEP_KINDS),
  route: z.nullable(z.enum(UI_ROUTE_IDS as [string, ...string[]])),
  anchor: z.optional(Anchor),
  labelKey: z.optional(z.string().check(z.maxLength(120))),
  drawer: z.optional(z.string().check(z.maxLength(40))),
  tab: z.optional(z.string().check(z.maxLength(40))),
  text: z.optional(z.string().check(z.maxLength(GUIDE_TEXT_MAX))),
});

export const GuidePlanWire = z.strictObject({
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(GUIDE_TITLE_MAX)),
  steps: z.array(GuideStepWire).check(z.minLength(1), z.maxLength(GUIDE_MAX_STEPS)),
});
