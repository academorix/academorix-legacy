import type {
  PlatformTour,
  PlatformTourApp,
  PlatformTourKind,
  PlatformTourRecord,
  PlatformTourSlide,
} from "@academorix/domain";

/*
 * The Tours editor's rules (pure, tested): filtering the list, and the edits one tour goes through
 * before it is saved (add, remove and move a slide, set a slide's words, picture, scene and
 * spotlight). The words are English and Arabic, and Russian when the operator writes it (optional:
 * empty Russian words are dropped before the check and the save, `forSave`). Rewriting the English
 * words clears the slide's `keys` (the code message keys it was seeded from), so a language the
 * record has no words for shows English instead of a translation of words that are gone; Russian
 * words kept from before may then be out of date (`russianMayBeStale`). The server checks every
 * save again (`checkPlatformGuide`); the screen shows `validatePlatformTour`'s first problem as it goes.
 */

export type TourLocale = "en" | "ar" | "ru";
export const TOUR_LOCALES: readonly TourLocale[] = ["en", "ar", "ru"];
/** The languages a record may leave out (the domain requires English and Arabic). */
export const OPTIONAL_TOUR_LOCALES: readonly TourLocale[] = ["ru"];

/** The most slides a tour of this kind may have (`TOUR_LIMITS.slides` in the domain). */
export const MAX_SLIDES: Readonly<Record<PlatformTourKind, number>> = {
  story: 5,
  welcome: 5,
  whats_new: 8,
};

export interface TourFilter {
  app: "all" | PlatformTourApp;
  kind: "all" | PlatformTourKind;
  query: string;
}

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The English title of the first slide: what a person calls the tour. */
export const tourTitle = (t: Pick<PlatformTour, "id" | "slides">): string =>
  t.slides[0]?.text.en.title || t.id;

/** The tours that match the filter, in the order the server sent (app, then `order`). */
export function filterTours<T extends PlatformTourRecord>(tours: readonly T[], f: TourFilter): T[] {
  const needle = normalize(f.query.trim());
  return tours.filter((t) => {
    if (f.app !== "all" && t.app !== f.app) return false;
    if (f.kind !== "all" && t.kind !== f.kind) return false;
    if (!needle) return true;
    const hay = [
      t.id,
      t.surface,
      t.module ?? "",
      ...t.audience,
      ...t.slides.map((s) => s.text.en.title),
    ];
    return normalize(hay.join(" ")).includes(needle);
  });
}

/** The tour as the server saves it (without what the list adds). */
export function toTour(r: PlatformTourRecord): PlatformTour {
  const { stored: _stored, updatedAt: _updatedAt, ...tour } = r;
  return structuredClone(tour);
}

/** Whether the draft differs from what was loaded. */
export const isDirty = (loaded: PlatformTour, draft: PlatformTour): boolean =>
  JSON.stringify(loaded) !== JSON.stringify(draft);

/** "s3" after "s1", "s2": the next free slide key. */
export function nextSlideKey(slides: readonly Pick<PlatformTourSlide, "key">[]): string {
  const used = new Set(slides.map((s) => s.key));
  let n = slides.length + 1;
  while (used.has(`s${n}`)) n += 1;
  return `s${n}`;
}

const blankSlide = (key: string): PlatformTourSlide => ({
  key,
  picture: null,
  scene: null,
  spotlight: null,
  text: { en: { title: "", body: "" }, ar: { title: "", body: "" } },
  keys: null,
  cta: null,
});

export const canAddSlide = (t: PlatformTour): boolean => t.slides.length < MAX_SLIDES[t.kind];

export function addSlide(t: PlatformTour): PlatformTour {
  if (!canAddSlide(t)) return t;
  return { ...t, slides: [...t.slides, blankSlide(nextSlideKey(t.slides))] };
}

export function removeSlide(t: PlatformTour, key: string): PlatformTour {
  if (t.slides.length <= 1) return t;
  return { ...t, slides: t.slides.filter((s) => s.key !== key) };
}

/** Move a slide one place earlier (-1) or later (+1); the ends stay. */
export function moveSlide(t: PlatformTour, key: string, delta: -1 | 1): PlatformTour {
  const i = t.slides.findIndex((s) => s.key === key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= t.slides.length) return t;
  const slides = [...t.slides];
  [slides[i], slides[j]] = [slides[j]!, slides[i]!];
  return { ...t, slides };
}

export function patchSlide(
  t: PlatformTour,
  key: string,
  patch: Partial<Pick<PlatformTourSlide, "picture" | "scene" | "spotlight" | "cta">>,
): PlatformTour {
  return { ...t, slides: t.slides.map((s) => (s.key === key ? { ...s, ...patch } : s)) };
}

/** Set one field of a slide's words. English words drop `keys` (see the header). */
export function setWords(
  t: PlatformTour,
  key: string,
  locale: TourLocale,
  field: "title" | "body",
  value: string,
): PlatformTour {
  return {
    ...t,
    slides: t.slides.map((s) =>
      s.key === key
        ? {
            ...s,
            keys: locale === "en" ? null : s.keys,
            text: {
              ...s.text,
              [locale]: { title: "", body: "", ...s.text[locale], [field]: value },
            },
          }
        : s,
    ),
  };
}

/** Set a call to action's label in one language (the slide keeps its other fields). */
export function setCtaLabel(
  t: PlatformTour,
  key: string,
  locale: TourLocale,
  value: string,
): PlatformTour {
  return {
    ...t,
    slides: t.slides.map((s) =>
      s.key === key && s.cta
        ? {
            ...s,
            cta: {
              ...s.cta,
              labelKey: locale === "en" ? null : s.cta.labelKey,
              label: { ...s.cta.label, [locale]: value },
            },
          }
        : s,
    ),
  };
}

const blank = (v: string | undefined) => !v || v.trim().length === 0;

/**
 * The tour as it is checked and saved: an optional language (Russian) left empty is dropped, so an
 * untouched or cleared Russian field never fails the check (a title is required wherever words
 * exist) and the apps fall back as if it had never been written. Half-written words stay, so the
 * check names them.
 */
export function forSave(t: PlatformTour): PlatformTour {
  const drop = (rec: Record<string, unknown>, empty: (v: unknown) => boolean) => {
    const out = { ...rec };
    for (const loc of OPTIONAL_TOUR_LOCALES) if (loc in out && empty(out[loc])) delete out[loc];
    return out;
  };
  return {
    ...t,
    slides: t.slides.map((s) => ({
      ...s,
      text: drop(s.text, (w) => {
        const x = w as { title?: string; body?: string } | undefined;
        return blank(x?.title) && blank(x?.body);
      }) as PlatformTourSlide["text"],
      cta: s.cta
        ? { ...s.cta, label: drop(s.cta.label, (l) => blank(l as string)) as typeof s.cta.label }
        : null,
    })),
  };
}

/**
 * Whether a slide's Russian words may be out of date: the English words (or the button's English
 * label) changed since the tour was loaded while the Russian ones it already had did not. A new
 * slide, or one with no Russian, has nothing to go stale.
 */
export function russianMayBeStale(loaded: PlatformTour, draft: PlatformTour, key: string): boolean {
  const before = loaded.slides.find((s) => s.key === key);
  const now = draft.slides.find((s) => s.key === key);
  if (!before || !now) return false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const ru = now.text.ru;
  const words =
    !!ru &&
    !(blank(ru.title) && blank(ru.body)) &&
    !same(before.text.en, now.text.en) &&
    same(before.text.ru, ru);
  const label =
    !blank(now.cta?.label.ru) &&
    !same(before.cta?.label.en, now.cta?.label.en) &&
    same(before.cta?.label.ru, now.cta?.label.ru);
  return words || label;
}

/**
 * What a viewer in `lang` sees for this slide (the apps' rule, `tourWordsFor`): the record's own
 * words in that language; else, while the slide is still on its code keys, the app's translation of
 * them (`from: "keys"`, the English shown here as a stand-in); else English. English and Arabic
 * are required, so only an optional language falls back.
 */
export function previewWords(
  s: Pick<PlatformTourSlide, "text" | "keys">,
  lang: TourLocale,
): { words: { title: string; body: string }; from: "own" | "keys" | "english" } {
  const own = s.text[lang];
  if (own && (!OPTIONAL_TOUR_LOCALES.includes(lang) || !(blank(own.title) && blank(own.body))))
    return { words: own, from: "own" };
  return { words: s.text.en, from: s.keys ? "keys" : "english" };
}

/** Show the tour again to everyone who saw an older version. */
export const bumpVersion = (t: PlatformTour): PlatformTour => ({ ...t, version: t.version + 1 });

/** The audience roles this app's tours already name (the editor offers these). */
export function audienceOptions(
  tours: readonly Pick<PlatformTour, "app" | "audience">[],
  app: PlatformTourApp,
  current: readonly string[] = [],
): string[] {
  const set = new Set<string>(current);
  for (const t of tours) if (t.app === app) for (const r of t.audience) set.add(r);
  return [...set].sort();
}

/** "welcome-family" → "Welcome family" (the picture's name in the picker; the picture itself carries no words). */
export const pictureLabel = (name: string): string => {
  const words = name.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** How many tours have a stored record (the rest are the app's own code tours). */
export const storedCount = (tours: readonly Pick<PlatformTourRecord, "stored">[]): number =>
  tours.filter((t) => t.stored).length;
