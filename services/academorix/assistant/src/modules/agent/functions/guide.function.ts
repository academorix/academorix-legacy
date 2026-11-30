import {
  ComposeGuideInput,
  GUIDE_MANIFEST,
  planGuide,
  UI_ROUTE_IDS,
  UI_ROUTES,
  type GuideManifestEntry,
  type GuidePlan,
  type UiApp,
} from "@academorix/domain";

import type { ReadTool } from "../../chat/functions/types.function";

/*
 * `compose_guide` (plan ai-full-scope §15, ADR 0037 addendum), only while `ai.guides` is on for the
 * academy and the person's AI permissions allow guides (`app.guides`). The model writes steps that
 * name manifest anchors and registered routes; `planGuide` keeps only what this person can follow:
 * unknown anchors and steps for the other app are dropped, a step needing a permission the person
 * lacks is dropped (the caller's own IAM grants, `can`), and a step on a write control always
 * waits for the person's own press. The page's markup, text and screenshots are never sent: the
 * model reads only how many steps were kept. The plan goes to the person as a `guide` block
 * (chat-agent.ts), played by the app's one guide player. Pure apart from the injected checks.
 */

export const GUIDE_TOOL = "compose_guide";

export const GUIDE_EMPTY =
  "None of those steps can be shown to this person here: describe where to go in words.";
export const GUIDE_HEALTH = "Leave health or safeguarding out of guide steps.";

/**
 * The anchors this person can be guided to in this app (ids and where they are; never markup),
 * for the model's tool descriptions. A write control is marked "the person presses".
 */
export function anchorCatalogue(
  app: UiApp | null,
  can: (permission: string) => boolean,
  manifest: Readonly<Record<string, GuideManifestEntry>> = GUIDE_MANIFEST,
): string {
  return Object.entries(manifest)
    .filter(([, e]) => (!app || e.apps.includes(app)) && (!e.permission || can(e.permission)))
    .map(
      ([id, e]) =>
        `${id}${e.route ? ` (on ${e.route})` : ""}${e.write ? " [the person presses]" : ""}`,
    )
    .join(", ");
}

/** The routes of this app (all of them when the app is unknown). */
export const appRoutes = (app: UiApp | null): string =>
  UI_ROUTE_IDS.filter((r) => !app || (UI_ROUTES[r].apps as readonly UiApp[]).includes(app)).join(
    ", ",
  );

export function guideTool(ctx: {
  can(permission: string): boolean;
  app: UiApp | null;
  /** Special-category words in a text (checks.ts `specialTerms`). */
  specialTerms(text: string): string[];
  /** Tests only: another manifest (default: the generated one). */
  manifest?: Readonly<Record<string, GuideManifestEntry>>;
}): ReadTool {
  return {
    kind: "read",
    name: "compose_guide",
    description: `Build a short step-by-step guide (at most 8 steps) that shows the person where to do something: navigate (a route id), spotlight (an anchor and one short line) or wait_for_action (an anchor the person presses themself, then the guide goes on). Steps on controls that change something always wait for the person. Routes: ${appRoutes(ctx.app)}. Anchors: ${anchorCatalogue(ctx.app, ctx.can, ctx.manifest) || "none"}.`,
    audiences: ["staff", "family", "athlete", "coach", "owner", "finance"],
    input: ComposeGuideInput,
    async run(input) {
      const parsed = ComposeGuideInput.parse(input);
      const words = [parsed.title, ...parsed.steps.map((s) => ("text" in s ? s.text : ""))].join(
        "\n",
      );
      if (ctx.specialTerms(words).length) throw new Error(GUIDE_HEALTH);
      const { plan, dropped } = planGuide(parsed, {
        can: ctx.can,
        app: ctx.app,
        ...(ctx.manifest ? { manifest: ctx.manifest } : {}),
      });
      if (!plan.steps.length) throw new Error(GUIDE_EMPTY);
      return {
        model: {
          shown: true,
          steps: plan.steps.length,
          dropped: dropped.length,
          waitsForPress: plan.steps.filter((s) => s.kind === "wait_for_action").length,
        },
        raw: plan satisfies GuidePlan,
      };
    },
  };
}

/** The guide's words the person will see (checked with the answer, like block labels). */
export function guideWords(raw: unknown): string {
  const plan = raw as Partial<GuidePlan> | null | undefined;
  if (!plan || !Array.isArray(plan.steps)) return "";
  return [plan.title ?? "", ...plan.steps.map((s) => s.text ?? "")].filter(Boolean).join("\n");
}
