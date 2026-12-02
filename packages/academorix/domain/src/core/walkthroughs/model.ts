/*
 * Walkthrough stories (spec 053): the content model. Data only — each app defines its own
 * catalogue with `defineStories`, so no product value lives here.
 */

/** A string id the app resolves to an illustration — never a URL. */
export type IllustrationRef = string;

export type StoryCta<Key extends string, Route extends string> =
  | { id: string; label: Key; kind: "route"; href: Route; text?: string }
  | { id: string; label: Key; kind: "action"; action: string; text?: string };

export interface Slide<Key extends string, Route extends string> {
  title: Key;
  body: Key;
  illustration: IllustrationRef;
  /*
   * Set only on a slide that comes from a platform record (`platform-tours.ts`): the slide's own
   * picture (a brand illustration name, no words), the StoryScene and spotlight target it names,
   * and its words for the viewer's language (`title` / `body` / `label` stay the code seed's keys).
   */
  picture?: string;
  scene?: string;
  spotlight?: string;
  text?: { title: string; body: string };
  cta?: StoryCta<Key, Route>;
}

export interface Story<
  Surface extends string,
  Role extends string,
  Module extends string,
  Key extends string,
  Route extends string,
> {
  /** Stable, dot-separated ("console.schedule.coach"); the analytics story_id. */
  id: string;
  surface: Surface;
  /** Bump to re-show to everyone who saw an older version. */
  version: number;
  /** Hidden (no autoplay, no replay) when the module is off; null = always on. */
  module: Module | null;
  /** Empty = everyone who can open the surface. Presentation only — the server decides access. */
  audience: readonly Role[];
  /** A path the viewer must be able to open; defaults to the surface's route. */
  href?: Route;
  slides: readonly Slide<Key, Route>[];
}

export interface SeenRecord {
  version: number;
  outcome: "completed" | "skipped";
  at: string;
}
export type SeenMap = Readonly<Record<string, SeenRecord>>;
export interface ToursValue {
  v: 1;
  seen: SeenMap;
}

export interface Viewer<Role extends string, Module extends string> {
  roles: readonly Role[];
  modulesEnabled: ReadonlySet<Module>;
  canOpen: (href: string) => boolean;
  autoplay: boolean;
}
