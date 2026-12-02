/**
 * The landing's legal and consent texts in the local snapshot, by landing key (`./legal-text.constant.ts`):
 * the adapter between the landing's English-keyed dictionaries and the shared legal-text rules of
 * `@academorix/i18n`. Read by the CI check (`scripts/land-legal.test.mjs`, `scripts/land-legal.mjs`),
 * the dictionary writers (`scripts/gen-dictionary-assets.mjs`, `scripts/land-i18n-assemble.mjs`) and
 * the seed (`apps/academorix/cms/scripts/seed.ts`). Never imported by a component or the route code: it reads
 * the snapshot (`./local.constant.ts`, held by `scripts/content-boundary.test.mjs`).
 */
import { isPinned } from "./legal-pin.constant";
import {
  NAVIGATION_ROOT,
  SITE_SETTINGS_ROOT,
  docRoot,
  fieldKey,
  isHostingClaimKey,
  isHostingText,
  isLandingLegalKey,
  itemKey,
  withLegalEnglish,
  type ReviewRecords,
} from "./legal-text.constant";
import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local.constant";
import { dictionaryFor, isTechnical, translate, type Dictionary } from "./translate.constant";

/** One string of a content value, where it sits and whether it is legal or consent text. */
export interface LandingString {
  /** The landing key (`page.trust.sections[6:dpaRequest].lede`). */
  key: string;
  /** The field that holds it (an array item's field is its array's). */
  field: string | undefined;
  text: string;
  /** Inside a pinned legal page (`./legal-pin.constant.ts`): legal text as a whole. */
  pinned: boolean;
  /**
   * Legal or consent text: pinned, at a key `LANDING_LEGAL_TEXTS` names, a tagged hosting claim, or
   * a hosting text.
   */
  legal: boolean;
  /** A hosting claim tagged by its key (`LANDING_LEGAL_TEXTS.hostingClaims`). */
  hostingClaim: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Every translatable string of `value` (technical fields left out, as `translate` leaves them),
 * with its landing key under `root`. `titleMark` is left out: it is a part of its title.
 */
export function landingStrings(value: unknown, root: string, pinned = false): LandingString[] {
  const out: LandingString[] = [];
  const walk = (v: unknown, field: string | undefined, key: string) => {
    if (typeof v === "string") {
      if (!isTechnical(field, v)) {
        const hostingClaim = isHostingClaimKey(key);
        out.push({
          key,
          field,
          text: v,
          pinned,
          legal: pinned || isLandingLegalKey(key) || hostingClaim || isHostingText(v),
          hostingClaim,
        });
      }
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((item, i) => walk(item, field, itemKey(key, i, item)));
      return;
    }
    if (!isRecord(v)) return;
    for (const [f, child] of Object.entries(v))
      if (f !== "titleMark") walk(child, f, fieldKey(key, f));
  };
  walk(value, undefined, root);
  return out;
}

/** One content value of the snapshot: a document, the navigation or the site settings. */
export interface SnapshotRoot {
  root: string;
  value: unknown;
  pinned: boolean;
  /** The value as the landing serves it in `locale` with `dict` (`./index.ts`). */
  served(dict: Dictionary, locale: string, records?: ReviewRecords): unknown;
}

/** Every document, the navigation and the site settings of the snapshot. */
export function snapshotRoots(): SnapshotRoot[] {
  const roots: SnapshotRoot[] = [];
  for (const docs of Object.values(LOCAL_DOCS))
    for (const doc of docs) {
      const root = docRoot(doc);
      roots.push({
        root,
        value: doc,
        pinned: isPinned(doc._type, doc.slug),
        served: (dict, locale, records) =>
          withLegalEnglish(
            translate(doc, dictionaryFor(doc, dict, locale, records)).value,
            doc,
            root,
            locale,
            records,
          ),
      });
    }
  roots.push({
    root: NAVIGATION_ROOT,
    value: LOCAL_NAVIGATION,
    pinned: false,
    served: (dict, locale, records) =>
      withLegalEnglish(
        translate(LOCAL_NAVIGATION, dict).value,
        LOCAL_NAVIGATION,
        NAVIGATION_ROOT,
        locale,
        records,
      ),
  });
  roots.push({
    root: SITE_SETTINGS_ROOT,
    value: LOCAL_SITE_SETTINGS,
    pinned: false,
    served: (dict, locale, records) =>
      withLegalEnglish(
        translate(LOCAL_SITE_SETTINGS, dict).value,
        LOCAL_SITE_SETTINGS,
        SITE_SETTINGS_ROOT,
        locale,
        records,
      ),
  });
  return roots;
}

/** Every string of the snapshot, by landing key. */
export function snapshotStrings(roots: readonly SnapshotRoot[] = snapshotRoots()): LandingString[] {
  return roots.flatMap((r) => landingStrings(r.value, r.root, r.pinned));
}

/**
 * The English texts the snapshot uses only as legal or consent text (a tagged hosting claim
 * included): a dictionary entry for one of them is read nowhere else, so a language that shows the approved English never carries it.
 * A text that is also ordinary copy somewhere ("Back", "On") is kept for that place; at the legal
 * key the English is put back by `withLegalEnglish`.
 */
export function legalOnlyTexts(strings: readonly LandingString[] = snapshotStrings()): Set<string> {
  const legal = new Set<string>();
  const ordinary = new Set<string>();
  for (const s of strings) (s.legal ? legal : ordinary).add(s.text);
  return new Set([...legal].filter((t) => !ordinary.has(t)));
}

/**
 * Whether a dictionary entry, by its English, is legal text a language that shows the approved
 * English never carries: one used only as legal or consent text (`legalOnly`), or one that says
 * where academy data is hosted (`hosting`: `check.config.json` `fallbackToEnglish.pattern`, the
 * data-hosting texts of ACA-2125, wherever they sit).
 */
export function isLegalEntry(
  english: string,
  legalOnly: ReadonlySet<string>,
  hosting: RegExp | null = null,
): boolean {
  return legalOnly.has(english) || (hosting?.test(english) ?? false);
}

/** The legal entries (`isLegalEntry`) of `dict` that carry words other than English. */
export function legalEntriesLeft(
  dict: Dictionary,
  legalOnly: ReadonlySet<string>,
  hosting: RegExp | null = null,
): string[] {
  return Object.entries(dict.strings)
    .filter(([en, tr]) => tr !== en && isLegalEntry(en, legalOnly, hosting))
    .map(([en]) => en);
}

/** `dict` without its legal entries (`isLegalEntry`) and their title marks. */
export function withoutLegalEntries(
  dict: Dictionary,
  legalOnly: ReadonlySet<string>,
  hosting: RegExp | null = null,
): Dictionary {
  const keep = (entries: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(entries).filter(([en]) => !isLegalEntry(en, legalOnly, hosting)),
    );
  // A section's own words (`scoped`, the Apps store's) pass the same filter, section by section.
  const scoped = Object.fromEntries(
    Object.entries(dict.scoped ?? {})
      .map(([type, entries]) => [type, keep(entries)] as const)
      .filter(([, entries]) => Object.keys(entries).length > 0),
  );
  return {
    strings: keep(dict.strings),
    marks: keep(dict.marks),
    ...(Object.keys(scoped).length ? { scoped } : {}),
  };
}

/**
 * The legal and consent texts the landing would serve in `locale` with `dict` in words other than
 * the English document's: `{ key, english, shown }` for each. Empty in a language that shows the
 * approved English; Arabic shows its own.
 */
export function translatedLegalStrings(
  dict: Dictionary,
  locale: string,
  records?: ReviewRecords,
  roots: readonly SnapshotRoot[] = snapshotRoots(),
): { key: string; english: string; shown: string }[] {
  const out: { key: string; english: string; shown: string }[] = [];
  for (const r of roots) {
    const english = landingStrings(r.value, r.root, r.pinned).filter((s) => s.legal);
    if (!english.length) continue;
    const shown = new Map(
      landingStrings(r.served(dict, locale, records), r.root).map((s) => [s.key, s.text]),
    );
    for (const s of english) {
      const text = shown.get(s.key) ?? s.text;
      if (text !== s.text) out.push({ key: s.key, english: s.text, shown: text });
    }
  }
  return out;
}

/** The landing key roots (`page.trust`, `siteSettings`) of the snapshot values that hold legal or consent text. */
export function rootsWithLegalText(roots: readonly SnapshotRoot[] = snapshotRoots()): string[] {
  return roots
    .filter((r) => landingStrings(r.value, r.root, r.pinned).some((s) => s.legal))
    .map((r) => r.root);
}
