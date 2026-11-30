import { defineStories, type StoryCatalogue } from "./define";
import type { Slide, Story, StoryCta } from "./model";
import type { ReleaseNote, WhatsNewItem } from "./whats-new";

/*
 * Platform tours (HARDCODED-SCAN-PLAN move 3, ACA-1540): the walkthrough content Ops manages. The
 * record (`assistant_platform_guides`, `/assistant/guides/platform`) holds, per tour, its slides, the
 * audience, the order and an on / off switch; the words are stored in English and Arabic (other
 * languages come through the translation job: `text` may carry more locales, and a slide that still
 * points at its code message keys shows those keys' translations in a language the record has no
 * words for). The code catalogues (console `story-defs.ts`, mobile `stories.ts`, `whats-new.ts`, the
 * welcome tour) stay as the SEED and the FALLBACK: a tour without a record, an invalid record or an
 * unreachable server shows the code's tour, so a screen is never empty.
 *
 * One picture per slide: `picture` is a brand illustration name (shapes only, never words; the
 * server checks it against the brand set). `scene` names the slide's StoryScene and `spotlight` the
 * control the player rings; both are plain keys the apps map (an unknown key is ignored, so a
 * newer record never breaks an older app).
 */

export type PlatformTourKind = "story" | "whats_new" | "welcome";
export const PLATFORM_TOUR_KINDS: readonly PlatformTourKind[] = ["story", "whats_new", "welcome"];
export type PlatformTourApp = "console" | "mobile";
export const PLATFORM_TOUR_APPS: readonly PlatformTourApp[] = ["console", "mobile"];

/** The two languages every record carries; the others are optional. */
export const TOUR_REQUIRED_LOCALES = ["en", "ar"] as const;

export interface TourText {
  title: string;
  body: string;
}
export type TourWords = Record<"en" | "ar", TourText> & Partial<Record<string, TourText>>;
export type TourLabel = Record<"en" | "ar", string> & Partial<Record<string, string>>;

export type PlatformTourCta =
  | { id: string; kind: "route"; href: string; label: TourLabel; labelKey: string | null }
  | { id: string; kind: "action"; action: string; label: TourLabel; labelKey: string | null };

export interface PlatformTourSlide {
  /** Stable inside the tour ("s1", "scope"); the editor keeps it when slides are reordered. */
  key: string;
  /** A brand illustration name: one picture for this slide, no words in it. */
  picture: string | null;
  /** The slide's StoryScene key (apps ignore a key they do not know). */
  scene: string | null;
  /** The control or anchor the player rings on this slide (a guide anchor, a header control). */
  spotlight: string | null;
  text: TourWords;
  /** The code message keys this slide was seeded from; cleared when the words are rewritten. */
  keys: { title: string; body: string } | null;
  cta: PlatformTourCta | null;
}

export interface PlatformTourRelease {
  /** Increases by one per release (the Seen Record's version). */
  number: number;
  /** The changelog's version ("1.0.0"). */
  version: string;
  /** ISO date. */
  date: string;
}

export interface PlatformTour {
  /** "console.overview.coach", "mobile.family.home", "whats-new.console", "welcome.console". */
  id: string;
  kind: PlatformTourKind;
  app: PlatformTourApp;
  /** The section the story belongs to (console surface, `mobile:<persona>:<tab>`); "" for the others. */
  surface: string;
  /** Bump to show the tour again to everyone who saw an older one. */
  version: number;
  module: string | null;
  /** Empty = everyone who can open the surface. Presentation only: the server decides access. */
  audience: string[];
  /** Position in the Ops list and the replay list (lower first). */
  order: number;
  enabled: boolean;
  href: string | null;
  release: PlatformTourRelease | null;
  slides: PlatformTourSlide[];
}

/** What the server returns to Ops: the code seed overlaid with the stored records. */
export interface PlatformTourRecord extends PlatformTour {
  /** A record exists (an operator changed or adopted it); false = the app shows its own code tour. */
  stored: boolean;
  /** When the record last changed; null while it is only the code seed. */
  updatedAt: string | null;
}

export const TOUR_LIMITS = {
  /** Slides: stories and the welcome tour follow `MAX_SLIDES`; a release has up to eight highlights. */
  slides: { story: 5, welcome: 5, whats_new: 8 } as const,
  title: 80,
  body: 400,
  label: 40,
  id: 64,
  audience: 12,
} as const;

const ID = /^[a-z0-9.:_-]{1,64}$/;
const KEY = /^[A-Za-z0-9._:-]{1,80}$/;
const NAME = /^[A-Za-z0-9_-]{1,48}$/;
const hasControl = (s: string) =>
  [...s].some((c) => {
    const n = c.codePointAt(0)!;
    return (n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127;
  });

export interface TourCheckContext {
  /** The brand illustration names (words never appear in them); a slide's picture must be one. */
  pictures: ReadonlySet<string>;
  /** The guide anchors a console / mobile spotlight may name; omit to accept any well-formed key. */
  anchors?: ReadonlySet<string>;
}

const checkText = (where: string, t: unknown, withBody = true): string | null => {
  const x = t as Partial<TourText> | null;
  if (typeof x !== "object" || x === null) return `${where} is missing`;
  if (
    typeof x.title !== "string" ||
    x.title.trim().length < 1 ||
    x.title.length > TOUR_LIMITS.title
  )
    return `${where} title needs 1–${TOUR_LIMITS.title} characters`;
  if (hasControl(x.title)) return `${where} title has control characters`;
  const body = x.body ?? "";
  if (typeof body !== "string" || body.length > TOUR_LIMITS.body || hasControl(body))
    return `${where} body is longer than ${TOUR_LIMITS.body} characters or has control characters`;
  if (withBody && body.trim().length < 1) return `${where} body is empty`;
  return null;
};

/**
 * Shape and rule check for one tour (the server's save and the editor share it). Returns the
 * first problem in plain words, or null. Pure.
 */
export function validatePlatformTour(value: unknown, ctx: TourCheckContext): string | null {
  const v = value as Partial<PlatformTour> | null;
  if (typeof v !== "object" || v === null) return "a tour is an object";
  if (typeof v.id !== "string" || !ID.test(v.id))
    return "the id is lower-case words with dots, 64 characters at most";
  if (!PLATFORM_TOUR_KINDS.includes(v.kind as PlatformTourKind)) return "unknown kind";
  const kind = v.kind as PlatformTourKind;
  if (!PLATFORM_TOUR_APPS.includes(v.app as PlatformTourApp)) return "unknown app";
  if (typeof v.surface !== "string" || v.surface.length > 64) return "the surface is too long";
  if (kind === "story" && v.surface.length < 1) return "a story belongs to a surface";
  if (!Number.isInteger(v.version) || (v.version as number) < 1 || (v.version as number) > 10_000)
    return "the version is a whole number from 1";
  if (v.module !== null && (typeof v.module !== "string" || !NAME.test(v.module)))
    return "unknown module";
  if (
    !Array.isArray(v.audience) ||
    v.audience.length > TOUR_LIMITS.audience ||
    v.audience.some((r) => typeof r !== "string" || !NAME.test(r) || r.length > 32) ||
    new Set(v.audience).size !== v.audience.length
  )
    return "the audience is a list of distinct roles";
  if (!Number.isInteger(v.order) || (v.order as number) < 0 || (v.order as number) > 10_000)
    return "the order is a whole number";
  if (typeof v.enabled !== "boolean") return "on / off is missing";
  if (
    v.href !== null &&
    (typeof v.href !== "string" || !/^\/[\w\-./]{0,120}$/.test(v.href) || v.href.startsWith("//"))
  )
    return "href is a path inside the app";
  if (kind === "whats_new") {
    const r = v.release as Partial<PlatformTourRelease> | null | undefined;
    if (
      !r ||
      !Number.isInteger(r.number) ||
      (r.number as number) < 1 ||
      typeof r.version !== "string" ||
      !/^\d+\.\d+\.\d+$/.test(r.version) ||
      typeof r.date !== "string" ||
      Number.isNaN(Date.parse(r.date))
    )
      return "a release needs a number, a version (1.0.0) and a date";
  } else if (v.release != null) return "only What's new has a release";
  const slides = v.slides;
  if (!Array.isArray(slides) || slides.length < 1) return "needs at least one slide";
  if (slides.length > TOUR_LIMITS.slides[kind])
    return `needs 1–${TOUR_LIMITS.slides[kind]} slides, has ${slides.length}`;
  const keys = new Set<string>();
  for (const [i, s] of (slides as Partial<PlatformTourSlide>[]).entries()) {
    const where = `slide ${i + 1}`;
    if (typeof s !== "object" || s === null) return `${where} is missing`;
    if (typeof s.key !== "string" || !KEY.test(s.key)) return `${where} has no key`;
    if (keys.has(s.key)) return `${where} repeats a slide key`;
    keys.add(s.key);
    if (s.picture !== null) {
      if (typeof s.picture !== "string" || !ctx.pictures.has(s.picture))
        return `${where} picture is not in the brand set`;
    }
    for (const f of ["scene", "spotlight"] as const) {
      const x = s[f];
      if (x !== null && (typeof x !== "string" || !KEY.test(x)))
        return `${where} ${f} is not a key`;
    }
    if (s.spotlight && ctx.anchors && !ctx.anchors.has(s.spotlight))
      return `${where} spotlight names an unknown anchor`;
    const text = s.text as Partial<TourWords> | undefined;
    if (!text) return `${where} has no words`;
    for (const [loc, t] of Object.entries(text)) {
      if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(loc)) return `${where} has an unknown language`;
      // A highlight in a language the translators add later may leave the body out of the shape check.
      const bad = checkText(`${where} (${loc})`, t, kind !== "welcome");
      if (bad) return bad;
    }
    for (const loc of TOUR_REQUIRED_LOCALES)
      if (!text[loc]) return `${where} needs its ${loc === "en" ? "English" : "Arabic"} words`;
    if (s.keys != null) {
      const k = s.keys as { title?: unknown; body?: unknown };
      if (typeof k.title !== "string" || typeof k.body !== "string")
        return `${where} keys are title and body message keys`;
    }
    const c = s.cta;
    if (c != null) {
      if (kind !== "story") return `${where}: only a story has a call to action`;
      if (typeof c.id !== "string" || !KEY.test(c.id)) return `${where} CTA has no id`;
      if (c.kind === "route") {
        if (
          typeof c.href !== "string" ||
          !/^\/[\w\-./?=&#]{0,160}$/.test(c.href) ||
          c.href.startsWith("//")
        )
          return `${where} CTA needs a path inside the app`;
      } else if (c.kind === "action") {
        if (typeof c.action !== "string" || !KEY.test(c.action))
          return `${where} CTA needs a known action`;
      } else return `${where} CTA is a route or an action`;
      // English and Arabic are required; any other language present (Russian) follows the same
      // rule, so an empty label never becomes an empty button.
      const labels: [string, unknown][] = [
        ...TOUR_REQUIRED_LOCALES.map((loc): [string, unknown] => [loc, c.label?.[loc]]),
        ...Object.entries(c.label ?? {}).filter(
          ([loc]) => !(TOUR_REQUIRED_LOCALES as readonly string[]).includes(loc),
        ),
      ];
      for (const [loc, l] of labels) {
        if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(loc))
          return `${where} CTA label has an unknown language`;
        if (typeof l !== "string" || l.trim().length < 1 || l.length > TOUR_LIMITS.label)
          return `${where} CTA label needs 1–${TOUR_LIMITS.label} characters (${loc})`;
      }
    }
  }
  return null;
}

/** The record's words for `locale`: its own language, else null (the caller falls back to keys or English). */
export function tourWordsFor(
  slide: Pick<PlatformTourSlide, "text">,
  locale: string,
): TourText | null {
  return slide.text[locale] ?? slide.text[locale.split("-")[0] ?? locale] ?? null;
}

/*
 * Merging records into a code catalogue (the apps' stories). A record replaces the code story with
 * the same id; a record with a new id adds a story; a disabled record hides the story; no record
 * keeps the code story. A record that does not fit this app's catalogue (unknown surface or role,
 * a route CTA to a route this build lacks) is skipped, so the code story shows instead.
 */

export interface MergeOptions<Surface extends string, Role extends string, Route extends string> {
  roleOrder: readonly Role[];
  routes: Readonly<Record<Surface, Route>>;
  knownRoute?: (href: string) => boolean;
  /** The viewer's language tag ("en", "ar", "fr"). */
  locale: string;
  app: PlatformTourApp;
}

function storyFromRecord<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
>(t: PlatformTour, locale: string): Story<S, R, M, K, Rt> {
  const slides = t.slides.map((s): Slide<K, Rt> => {
    const words = tourWordsFor(s, locale);
    // No words in this language: a slide still on its code keys lets the app's translation show.
    const literal = words ?? (s.keys ? null : s.text.en);
    const cta = s.cta
      ? ({
          id: s.cta.id,
          label: (s.cta.labelKey ?? "") as K,
          ...(s.cta.kind === "route"
            ? { kind: "route" as const, href: s.cta.href as Rt }
            : { kind: "action" as const, action: s.cta.action }),
          ...(s.cta.labelKey && !(s.cta.label[locale] ?? s.cta.label[locale.split("-")[0]!])
            ? {}
            : {
                text: s.cta.label[locale] ?? s.cta.label[locale.split("-")[0]!] ?? s.cta.label.en,
              }),
        } as StoryCta<K, Rt>)
      : undefined;
    return {
      title: (s.keys?.title ?? "") as K,
      body: (s.keys?.body ?? "") as K,
      illustration: s.picture ?? t.surface,
      ...(s.picture ? { picture: s.picture } : {}),
      ...(s.scene ? { scene: s.scene } : {}),
      ...(s.spotlight ? { spotlight: s.spotlight } : {}),
      ...(literal ? { text: { title: literal.title, body: literal.body } } : {}),
      ...(cta ? { cta } : {}),
    };
  });
  return {
    id: t.id,
    surface: t.surface as S,
    version: t.version,
    module: t.module as M | null,
    audience: t.audience as R[],
    ...(t.href ? { href: t.href as Rt } : {}),
    slides,
  };
}

/**
 * The catalogue the app plays: `code` with the platform records applied. Never throws: an invalid
 * record falls back to the code story (or is left out when the code has none).
 */
export function mergePlatformStories<
  S extends string,
  R extends string,
  M extends string,
  K extends string,
  Rt extends string,
>(
  code: StoryCatalogue<S, R, M, K, Rt>,
  tours: readonly PlatformTour[] | null | undefined,
  opts: MergeOptions<S, R, Rt>,
): StoryCatalogue<S, R, M, K, Rt> {
  if (!tours?.length) return code;
  const mine = tours
    .filter((t) => t.kind === "story" && t.app === opts.app)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  if (!mine.length) return code;
  const byId = new Map(mine.map((t) => [t.id, t]));
  const out: Story<S, R, M, K, Rt>[] = [];
  const base = {
    roleOrder: opts.roleOrder,
    routes: opts.routes,
    ...(opts.knownRoute ? { knownRoute: opts.knownRoute } : {}),
  };
  const accept = (story: Story<S, R, M, K, Rt>): boolean => {
    try {
      defineStories([story], base);
      return true;
    } catch {
      return false;
    }
  };
  for (const s of code.stories) {
    const rec = byId.get(s.id);
    if (!rec) out.push(s);
    else if (!rec.enabled) continue;
    else {
      const merged = storyFromRecord<S, R, M, K, Rt>(rec, opts.locale);
      out.push(accept(merged) ? merged : s);
    }
    byId.delete(s.id);
  }
  for (const rec of byId.values()) {
    if (!rec.enabled) continue;
    const merged = storyFromRecord<S, R, M, K, Rt>(rec, opts.locale);
    if (accept(merged)) out.push(merged);
  }
  return defineStories(out, base);
}

/** A slide's words in the viewer's language: the record's literal text, else the app's translation of its key. */
export function slideWords(
  slide: { title: string; body: string; text?: TourText },
  translate: (key: string) => string,
): TourText {
  return slide.text ?? { title: translate(slide.title), body: translate(slide.body) };
}

/** A release note's highlight from a record's slide (literal words, or the code key's translation). */
const itemFromSlide = (s: PlatformTourSlide, locale: string): WhatsNewItem => {
  const words = tourWordsFor(s, locale) ?? (s.keys ? null : s.text.en);
  return {
    title: s.keys?.title ?? "",
    body: s.keys?.body ?? "",
    ...(words ? { text: { title: words.title, body: words.body } } : {}),
  };
};

/**
 * The release notes the app shows: `code` with the platform records of this app applied. A record
 * (`whats-new.<app>.<release>`) replaces that release's highlights for the app; a disabled one
 * hides them; a record for a release the code lacks adds it. Never throws; an invalid record is
 * ignored. The server sends a disabled record with no slides (its words stay on the server), so an
 * enabled record needs slides to count, a disabled one does not.
 */
export function mergePlatformReleases(
  code: readonly ReleaseNote[],
  tours: readonly PlatformTour[] | null | undefined,
  opts: { app: PlatformTourApp; locale: string },
): readonly ReleaseNote[] {
  const mine = (tours ?? []).filter(
    (t) =>
      t.kind === "whats_new" &&
      t.app === opts.app &&
      t.release &&
      (t.slides.length > 0 || !t.enabled),
  );
  if (!mine.length) return code;
  const byRelease = new Map(mine.map((t) => [t.release!.number, t]));
  const out: ReleaseNote[] = code.map((n) => {
    const rec = byRelease.get(n.release);
    if (!rec) return n;
    byRelease.delete(n.release);
    return {
      ...n,
      items: {
        ...n.items,
        [opts.app]: rec.enabled ? rec.slides.map((s) => itemFromSlide(s, opts.locale)) : [],
      },
    };
  });
  for (const rec of byRelease.values()) {
    if (!rec.enabled) continue;
    const empty = { console: [], mobile: [] } as ReleaseNote["items"];
    out.push({
      release: rec.release!.number,
      version: rec.release!.version,
      date: rec.release!.date,
      items: { ...empty, [opts.app]: rec.slides.map((s) => itemFromSlide(s, opts.locale)) },
    });
  }
  return out.sort((a, b) => a.release - b.release);
}

/*
 * The console welcome tour: one record (`welcome.console`) whose slides are keyed by the tour's
 * step ("scope", "search", "help"). It can switch the tour off, reword a step and take a step out
 * (a step with no slide is skipped); the steps' anchors and the "done" rules stay in the app.
 */
export interface WelcomeOverride {
  /** false = the tour is switched off for everyone. */
  enabled: boolean;
  /** Step key → its words in the viewer's language (a step without an entry keeps the app's words). */
  words: ReadonlyMap<string, TourText>;
  /** The steps the record keeps, in order; an empty list keeps the app's steps. */
  steps: readonly string[];
}

export function welcomeOverride(
  tours: readonly PlatformTour[] | null | undefined,
  opts: { app: PlatformTourApp; locale: string },
): WelcomeOverride | null {
  const rec = (tours ?? []).find((t) => t.kind === "welcome" && t.app === opts.app);
  if (!rec) return null;
  const words = new Map<string, TourText>();
  for (const s of rec.slides) {
    const w = tourWordsFor(s, opts.locale) ?? (s.keys ? null : s.text.en);
    if (w) words.set(s.key, w);
  }
  return { enabled: rec.enabled, words, steps: rec.slides.map((s) => s.key) };
}
