import type { ModuleKey } from "@academorix/api";
import {
  defineStories,
  mergePlatformStories,
  type IllustrationRef,
  type PlatformTour,
  type Persona,
  type Slide,
  type Story,
} from "@academorix/domain";

import type { AcademorixMessageKey } from "../../types/message.type";

/*
 * The mobile Story Catalogue (spec 053, decision O1): one story per real persona tab.
 * coach Today · Roster · Plans · Me; family Home · Schedule · Progress · Payments · Family;
 * athlete Home · Schedule · Progress · Goals · Me. Copy lives in the i18n catalogues as
 * `story.<id>.s<n>.title|body` and `story.<id>.cta.<ctaId>` (en, ar, ru).
 *
 * Bodies use sport-agnostic generic words (team, session, athlete, coach).
 */

export type MobileTab =
  | "today"
  | "roster"
  | "plans"
  | "home"
  | "schedule"
  | "progress"
  | "payments"
  | "family"
  | "goals"
  | "me";

export type StorySurface = `mobile:${Persona}:${MobileTab}`;

/** Routes a story CTA may open (each one must exist in the app). */
export const STORY_ROUTES = [
  "/coach/schedule",
  "/coach/roster",
  "/coach/plans",
  "/settings",
  "/safety",
  "/calendar-subscribe",
  "/family/progress",
  "/family/payments",
  "/athlete/schedule",
  "/athlete/progress",
  "/athlete/goals",
] as const;
export type StoryRoute = (typeof STORY_ROUTES)[number];

/** CTA hrefs are `StoryRoute`s (checked by `knownRoute` and `def`); typed `string` for the shared catalogue. */
export type MobileStory = Story<StorySurface, Persona, ModuleKey, AcademorixMessageKey, string>;

const key = (k: string) => k as AcademorixMessageKey;

function def(input: {
  persona: Persona;
  tab: MobileTab;
  module: ModuleKey | null;
  slides: number;
  cta?: { id: string; href: StoryRoute };
}): MobileStory {
  const id = `mobile.${input.persona}.${input.tab}`;
  const slides: Slide<AcademorixMessageKey, string>[] = Array.from(
    { length: input.slides },
    (_, i) => {
      const n = i + 1;
      const last = n === input.slides && input.cta;
      return {
        title: key(`story.${id}.s${n}.title`),
        body: key(`story.${id}.s${n}.body`),
        illustration: `${id}.${n}` as IllustrationRef,
        ...(last
          ? {
              cta: {
                id: input.cta!.id,
                label: key(`story.${id}.cta.${input.cta!.id}`),
                kind: "route" as const,
                href: input.cta!.href,
              },
            }
          : {}),
      };
    },
  );
  return {
    id,
    surface: `mobile:${input.persona}:${input.tab}`,
    version: 1,
    module: input.module,
    audience: [input.persona],
    slides,
  };
}

const DEFS: MobileStory[] = [
  def({
    persona: "coach",
    tab: "today",
    module: "schedule",
    slides: 4,
    cta: { id: "see-sessions", href: "/coach/schedule" },
  }),
  def({
    persona: "coach",
    tab: "roster",
    module: "rosters",
    slides: 3,
    cta: { id: "see-teams", href: "/coach/roster" },
  }),
  def({
    persona: "coach",
    tab: "plans",
    module: "studio",
    slides: 3,
    cta: { id: "open-plans", href: "/coach/plans" },
  }),
  def({
    persona: "coach",
    tab: "me",
    module: null,
    slides: 3,
    cta: { id: "open-settings", href: "/settings" },
  }),
  def({
    persona: "family",
    tab: "home",
    module: null,
    slides: 4,
    cta: { id: "add-pickup-person", href: "/safety" },
  }),
  def({
    persona: "family",
    tab: "schedule",
    module: "schedule",
    slides: 3,
    cta: { id: "subscribe-calendar", href: "/calendar-subscribe" },
  }),
  def({
    persona: "family",
    tab: "progress",
    module: null,
    slides: 3,
    cta: { id: "open-progress", href: "/family/progress" },
  }),
  def({
    persona: "family",
    tab: "payments",
    module: "invoices",
    slides: 3,
    cta: { id: "open-invoices", href: "/family/payments" },
  }),
  def({ persona: "family", tab: "family", module: null, slides: 3 }),
  def({
    persona: "athlete",
    tab: "home",
    module: null,
    slides: 3,
    cta: { id: "open-schedule", href: "/athlete/schedule" },
  }),
  def({
    persona: "athlete",
    tab: "schedule",
    module: "schedule",
    slides: 3,
    cta: { id: "subscribe-calendar", href: "/calendar-subscribe" },
  }),
  def({
    persona: "athlete",
    tab: "progress",
    module: null,
    slides: 3,
    cta: { id: "open-progress", href: "/athlete/progress" },
  }),
  def({
    persona: "athlete",
    tab: "goals",
    module: "goals",
    slides: 3,
    cta: { id: "open-goals", href: "/athlete/goals" },
  }),
  def({
    persona: "athlete",
    tab: "me",
    module: null,
    slides: 3,
    cta: { id: "open-settings", href: "/settings" },
  }),
];

const ROLE_ORDER: readonly Persona[] = ["coach", "family", "athlete"];
// A surface is a tab, not a route: the persona's root, which is always openable.
const SURFACE_ROUTES = Object.fromEntries(
  DEFS.map((d) => [d.surface, `/${d.audience[0]}`]),
) as Record<StorySurface, string>;
const knownRoute = (href: string) => (STORY_ROUTES as readonly string[]).includes(href);

export const MOBILE_STORIES = defineStories<
  StorySurface,
  Persona,
  ModuleKey,
  AcademorixMessageKey,
  string
>(DEFS, { roleOrder: ROLE_ORDER, routes: SURFACE_ROUTES, knownRoute });

/**
 * The stories the app plays: the code catalogue above (the SEED and the FALLBACK) with the platform
 * tours Ops manages laid over it (`mergePlatformStories`). Without records it is `MOBILE_STORIES`.
 */
export function mobileStoriesWith(
  tours: readonly PlatformTour[] | null | undefined,
  locale: string,
) {
  return mergePlatformStories(MOBILE_STORIES, tours, {
    roleOrder: ROLE_ORDER,
    routes: SURFACE_ROUTES,
    knownRoute,
    locale,
    app: "mobile",
  });
}

export const FIRST_TAB_STORIES: ReadonlySet<string> = new Set([
  "mobile.coach.today",
  "mobile.family.home",
  "mobile.athlete.home",
]);
