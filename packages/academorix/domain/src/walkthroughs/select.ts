import type { StoryCatalogue } from "./define";
import type { SeenMap, SeenRecord, Story, ToursValue, Viewer } from "./model";

/** The mobile player's slide time; the console dialog is manual (spec 053 O3). */
export const STORY_INTERVAL_MS = 5_000;
export const TOURS_MAX_ENTRIES = 200;
export const EMPTY_TOURS: ToursValue = { v: 1, seen: {} };

const better = (a: SeenRecord, b: SeenRecord): SeenRecord => {
  if (a.version !== b.version) return a.version > b.version ? a : b;
  if (a.outcome !== b.outcome) return a.outcome === "completed" ? a : b;
  return a.at >= b.at ? a : b;
};

/** Highest version wins; at equal version `completed` beats `skipped`; the later `at` breaks ties. */
export function mergeSeen(a: SeenMap, b: SeenMap): SeenMap {
  const out: Record<string, SeenRecord> = { ...a };
  for (const [id, r] of Object.entries(b)) out[id] = id in out ? better(out[id]!, r) : r;
  return out;
}

/** Shape check for the `tours.seen` setting (the server validator and the clients share it). */
export function validateToursValue(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return "must be an object";
  const v = value as { v?: unknown; seen?: unknown };
  if (v.v !== 1) return "must have v: 1";
  if (typeof v.seen !== "object" || v.seen === null || Array.isArray(v.seen))
    return "must have a seen map";
  const entries = Object.entries(v.seen as Record<string, unknown>);
  if (entries.length > TOURS_MAX_ENTRIES) return "has too many entries";
  for (const [id, r] of entries) {
    const rec = r as Partial<SeenRecord> | null;
    if (id.length < 1 || id.length > 64) return "has an invalid story id";
    if (
      typeof rec !== "object" ||
      rec === null ||
      !Number.isInteger(rec.version) ||
      (rec.version as number) < 1 ||
      (rec.outcome !== "completed" && rec.outcome !== "skipped") ||
      typeof rec.at !== "string" ||
      Number.isNaN(Date.parse(rec.at))
    )
      return `has an invalid record for "${id}"`;
  }
  return null;
}

type Cat<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
> = StoryCatalogue<S, R, M, K, Rt>;

/** A story the viewer may open now: module on, route openable. Replay (info button) uses this. */
export function isStoryAvailable<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
>(catalogue: Cat<S, R, M, K, Rt>, story: Story<S, R, M, K, Rt>, viewer: Viewer<R, M>): boolean {
  if (story.module !== null && !viewer.modulesEnabled.has(story.module)) return false;
  return viewer.canOpen(story.href ?? catalogue.routes[story.surface]);
}

/** Autoplay decision for a first visit. */
export function isStoryDue<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
>(
  catalogue: Cat<S, R, M, K, Rt>,
  story: Story<S, R, M, K, Rt>,
  viewer: Viewer<R, M>,
  seen: SeenMap,
): boolean {
  return (
    viewer.autoplay &&
    isStoryAvailable(catalogue, story, viewer) &&
    (seen[story.id]?.version ?? 0) < story.version
  );
}

/** How long an account counts as brand-new for the home surface's first-visit story. */
export const NEW_ACCOUNT_QUIET_MS = 24 * 60 * 60 * 1000;

/**
 * ACA-2229: a brand-new account's first dashboard is left to the onboarding (the setup
 * checklist, the welcome tour), so the home surface's story does not autoplay while the account
 * is under `NEW_ACCOUNT_QUIET_MS` old. Other sections still open their story on a first visit,
 * and the info button replays any story at any time. `accountCreatedAt` comes from the server
 * (`Me.user.createdAt`); absent or unreadable = not held (an older payload, a fixture).
 */
export function firstVisitHeld(s: {
  surface: string;
  home: string;
  accountCreatedAt: string | null | undefined;
  now: number;
}): boolean {
  if (s.surface !== s.home || !s.accountCreatedAt) return false;
  const created = Date.parse(s.accountCreatedAt);
  return !Number.isNaN(created) && s.now - created < NEW_ACCOUNT_QUIET_MS;
}

/**
 * The story for this viewer on a surface, or null. An audience-matched story beats a generic
 * one; a narrower audience beats a wider one; ties follow the catalogue's `roleOrder`.
 */
export function pickStory<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
>(catalogue: Cat<S, R, M, K, Rt>, surface: S, viewer: Viewer<R, M>): Story<S, R, M, K, Rt> | null {
  const rank = (s: Story<S, R, M, K, Rt>) =>
    Math.min(
      ...s.audience
        .filter((r) => viewer.roles.includes(r))
        .map((r) => catalogue.roleOrder.indexOf(r)),
    );
  const matched = catalogue
    .forSurface(surface)
    .filter(
      (s) =>
        (s.audience.length === 0 || s.audience.some((r) => viewer.roles.includes(r))) &&
        isStoryAvailable(catalogue, s, viewer),
    );
  const specific = matched
    .filter((s) => s.audience.length > 0)
    .sort((a, b) => a.audience.length - b.audience.length || rank(a) - rank(b));
  return specific[0] ?? matched.find((s) => s.audience.length === 0) ?? null;
}
