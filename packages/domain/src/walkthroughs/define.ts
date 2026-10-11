import type { Story } from "./model";

export const MAX_SLIDES = 5;

export class StoryCatalogueError extends Error {
  constructor(
    readonly storyId: string,
    message: string,
  ) {
    super(`story "${storyId}": ${message}`);
    this.name = "StoryCatalogueError";
  }
}

export interface StoryCatalogue<
  Surface extends string,
  Role extends string,
  Module extends string,
  Key extends string,
  Route extends string,
> {
  readonly stories: readonly Story<Surface, Role, Module, Key, Route>[];
  readonly roleOrder: readonly Role[];
  readonly routes: Readonly<Record<Surface, Route>>;
  get(id: string): Story<Surface, Role, Module, Key, Route> | undefined;
  forSurface(surface: Surface): readonly Story<Surface, Role, Module, Key, Route>[];
}

/**
 * Validates and freezes a catalogue (throws `StoryCatalogueError` naming the story): unique
 * ids, 1–MAX_SLIDES slides, version ≥ 1, known roles, route CTAs on known routes, known keys.
 */
export function defineStories<
  Surface extends string,
  Role extends string,
  Module extends string,
  Key extends string,
  Route extends string,
>(
  defs: readonly Story<Surface, Role, Module, Key, Route>[],
  opts: {
    roleOrder: readonly Role[];
    /** Surface → the route that opens it. */
    routes: Readonly<Record<Surface, Route>>;
    /** Whether a route CTA targets a real route (defaults to any). */
    knownRoute?: (href: string) => boolean;
    /** Every message key the catalogue may use (catches typos before a person sees them). */
    keys?: ReadonlySet<string>;
  },
): StoryCatalogue<Surface, Role, Module, Key, Route> {
  const ids = new Set<string>();
  for (const s of defs) {
    const fail = (m: string): never => {
      throw new StoryCatalogueError(s.id, m);
    };
    if (!/^[a-z0-9.:_-]{1,64}$/.test(s.id)) fail("id must be dot-separated, 64 chars at most");
    if (ids.has(s.id)) fail("duplicate id");
    ids.add(s.id);
    if (!Number.isInteger(s.version) || s.version < 1) fail("version must be an integer ≥ 1");
    if (!(s.surface in opts.routes)) fail(`unknown surface "${s.surface}"`);
    if (s.slides.length < 1 || s.slides.length > MAX_SLIDES)
      fail(`needs 1–${MAX_SLIDES} slides, has ${s.slides.length}`);
    for (const r of s.audience)
      if (!opts.roleOrder.includes(r)) fail(`audience role "${r}" is not in roleOrder`);
    for (const slide of s.slides) {
      for (const k of [slide.title, slide.body, slide.cta?.label])
        if (k && opts.keys && !opts.keys.has(k)) fail(`missing message key "${k}"`);
      const c = slide.cta;
      if (c?.kind === "route" && opts.knownRoute && !opts.knownRoute(c.href))
        fail(`CTA "${c.id}" targets an unknown route "${c.href}"`);
    }
  }
  const stories = Object.freeze([...defs]);
  return {
    stories,
    roleOrder: opts.roleOrder,
    routes: opts.routes,
    get: (id) => stories.find((s) => s.id === id),
    forSurface: (surface) => stories.filter((s) => s.surface === surface),
  };
}
