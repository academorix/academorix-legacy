import type { Story } from "./model";

export class StoryCatalogueError extends Error {
  constructor(storyId: string, message: string) {
    super(`story "${storyId}": ${message}`);
    this.name = "StoryCatalogueError";
  }
}

export interface StoryCatalogue<S extends Story<string, string, string, string, string>> {
  readonly stories: readonly S[];
  readonly byId: ReadonlyMap<string, S>;
  /** Every Story (all audience variants) of a surface. */
  forSurface(surface: S["surface"]): readonly S[];
  /** Role order for picking among role variants (first wins). */
  readonly roleOrder: readonly string[];
}

/**
 * Validates and freezes an app's stories (Requirement 1.4): duplicate id, 1-5 slides, version
 * >= 1, a CTA route that is not a known route, two stories with the same surface + audience.
 * Types are inferred from the app's arguments.
 */
export function defineStories<S extends Story<string, string, string, string, string>>(
  defs: readonly S[],
  opts: { roleOrder: readonly string[]; routes: readonly string[] },
): StoryCatalogue<S> {
  const byId = new Map<string, S>();
  const slots = new Set<string>();
  for (const s of defs) {
    if (byId.has(s.id)) throw new StoryCatalogueError(s.id, "duplicate id");
    if (!Number.isInteger(s.version) || s.version < 1)
      throw new StoryCatalogueError(s.id, "version must be an integer >= 1");
    if (s.slides.length < 1 || s.slides.length > 5)
      throw new StoryCatalogueError(s.id, "needs 1-5 slides");
    for (const slide of s.slides)
      if (slide.cta?.kind === "route" && !opts.routes.includes(slide.cta.href))
        throw new StoryCatalogueError(s.id, `unknown CTA route ${slide.cta.href}`);
    const slot = `${s.surface}|${[...s.audience].sort().join(",")}`;
    if (slots.has(slot))
      throw new StoryCatalogueError(s.id, "same surface and audience as another story");
    slots.add(slot);
    byId.set(s.id, s);
  }
  const stories = Object.freeze([...defs]);
  return Object.freeze({
    stories,
    byId,
    roleOrder: opts.roleOrder,
    forSurface: (surface: S["surface"]) => stories.filter((s) => s.surface === surface),
  });
}
