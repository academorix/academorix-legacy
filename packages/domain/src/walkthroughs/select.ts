import type { StoryCatalogue } from "./define";
import type { SeenRecord, Story, ToursValue, Viewer } from "./model";

type AnyStory = Story<string, string, string, string, string>;
type Roles = Pick<Viewer<string, string>, "roles">;

const rank = (r: SeenRecord): [number, number, string] => [
  r.version,
  r.outcome === "completed" ? 1 : 0,
  r.at,
];

const beats = (a: SeenRecord, b: SeenRecord) => {
  const [x, y] = [rank(a), rank(b)];
  return x[0] !== y[0] ? x[0] > y[0] : x[1] !== y[1] ? x[1] > y[1] : x[2] > y[2];
};

/** Highest version wins; at equal version `completed` beats `skipped`; later `at` breaks ties. */
export function mergeSeen(a: ToursValue["seen"], b: ToursValue["seen"]): ToursValue["seen"] {
  const out: ToursValue["seen"] = { ...a };
  for (const [id, rec] of Object.entries(b)) {
    const mine = out[id];
    if (!mine || beats(rec, mine)) out[id] = rec;
  }
  return out;
}

/** Shape check for the settings definition: <= 200 entries, id <= 64 chars, version >= 1. */
export function validateToursValue(value: unknown): string | null {
  const v = value as ToursValue | null;
  if (!v || typeof v !== "object" || v.v !== 1 || !v.seen || typeof v.seen !== "object")
    return "must be { v: 1, seen: {...} }";
  const entries = Object.entries(v.seen);
  if (entries.length > 200) return "has too many entries";
  for (const [id, r] of entries) {
    if (id.length > 64) return "has an id that is too long";
    if (
      !r ||
      !Number.isInteger(r.version) ||
      r.version < 1 ||
      (r.outcome !== "completed" && r.outcome !== "skipped") ||
      typeof r.at !== "string"
    )
      return "has a malformed record";
  }
  return null;
}

/** The variant for this viewer, or null. A role-matched variant beats a generic one; ties follow roleOrder. */
export function pickStory<S extends AnyStory>(
  catalogue: StoryCatalogue<S>,
  surface: S["surface"],
  viewer: Roles,
): S | null {
  const all = catalogue.forSurface(surface);
  const order = (s: AnyStory) =>
    Math.min(
      ...s.audience
        .filter((r) => viewer.roles.includes(r))
        .map((r) => {
          const i = catalogue.roleOrder.indexOf(r);
          return i < 0 ? Number.MAX_SAFE_INTEGER : i;
        }),
    );
  const matched = all
    .filter((s) => s.audience.some((r) => viewer.roles.includes(r)))
    .sort((a, b) => order(a) - order(b));
  return matched[0] ?? all.find((s) => s.audience.length === 0) ?? null;
}

/** Replay (info button, Settings): module on and route openable, ignoring Autoplay and Seen. */
export function isStoryAvailable(
  story: AnyStory,
  viewer: Pick<Viewer<string, string>, "modulesEnabled" | "canOpen">,
): boolean {
  return (
    (story.module === null || viewer.modulesEnabled.has(story.module)) &&
    (story.href === undefined || viewer.canOpen(story.href))
  );
}

/** Autoplay decision for a first visit. */
export function isStoryDue(
  story: AnyStory,
  viewer: Viewer<string, string>,
  seen: ToursValue["seen"],
): boolean {
  return (
    viewer.autoplay &&
    isStoryAvailable(story, viewer) &&
    (seen[story.id]?.version ?? 0) < story.version
  );
}
