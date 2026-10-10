/*
 * Spec 053: the walkthrough content model. Types only — each app defines its own catalogue with
 * `defineStories()`; no role, module, surface or locale value lives in this package.
 */

/** A string id the app resolves to a lazily loaded illustration — never a URL. */
export type IllustrationRef = string & { readonly __illustration: unique symbol };

export type StoryCta<Key extends string, Route extends string> =
  | { id: string; label: Key; kind: "route"; href: Route }
  | { id: string; label: Key; kind: "action"; action: string };

export interface Slide<Key extends string, Route extends string> {
  title: Key;
  body: Key;
  illustration: IllustrationRef;
  cta?: StoryCta<Key, Route>;
}

export interface Story<
  Surface extends string,
  Role extends string,
  Module extends string,
  Key extends string,
  Route extends string,
> {
  /** Stable, dot-separated ("mobile.family.home"); the analytics story_id. */
  id: string;
  surface: Surface;
  /** Bump to re-show to everyone who saw an older version. */
  version: number;
  /** Hidden (no autoplay, no replay) when the module is not enabled; null = always on. */
  module: Module | null;
  /** Empty = everyone who can open the surface. Roles or personas; presentation only. */
  audience: readonly Role[];
  /** A path the viewer must be able to open; defaults to allowing the surface. */
  href?: Route;
  slides: readonly Slide<Key, Route>[];
}

export interface SeenRecord {
  version: number;
  outcome: "completed" | "skipped";
  at: string;
}
export interface ToursValue {
  v: 1;
  seen: Record<string, SeenRecord>;
}

export interface Viewer<Role extends string, Module extends string> {
  /** Console: the caller's role keys; mobile: [persona]. */
  roles: readonly Role[];
  modulesEnabled: ReadonlySet<Module>;
  /** Console: canOpenConsolePath; mobile: route enabled. */
  canOpen: (href: string) => boolean;
  autoplay: boolean;
}

/** One slide every 5 seconds (mobile player; the console dialog is manual by default). */
export const STORY_INTERVAL_MS = 5_000;
