/**
 * The legal-text detector (CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries
 * legal or consent text). It does not read `check.config.json` `legalTexts`: it looks at every
 * catalogue key on its own, by the key's name and by its English wording, so a new consent or
 * acceptance text is caught even when nobody listed it. A flagged key may carry words other than
 * English in a machine-translated catalogue only when `legal-detector.json` clears it: reviewed
 * (that language's translation was signed off), allow (a false positive, with the reason) or
 * except (held by a ruling).
 *
 * Its generator mode (`legalFallbackKeys`, run by `scripts/legal-fallback-keys.mjs`) writes
 * `legal-fallback.keys` (ACA-2987): the flagged keys plus the `legalTexts` ones, which every
 * catalogue but the approved English and Arabic leaves out, so the reader sees the approved words
 * with the "translation pending review" line (`core/pending-review.ts`). It scans the desktop app's
 * own catalogues too (`check.config.json` `legalNamespaces`: `apps/academorix/console/src/constants/desktop-strings`),
 * whose flagged keys it lists as `desktop:<dotted key>`.
 */

type Catalog = Readonly<Record<string, string>>;

/**
 * Key names: a word that starts a key segment or a camelCase word (`consent.body`,
 * `cardPhoto.agreeTitle`, `incident.signOffIntro`, `rules.accept`, `signup.academy.dpaLink`).
 * The word may run on (`consents`, `agreed`, `acceptRules`); `terms` and `dpa` must end there.
 */
export const LEGAL_KEY_PATTERN =
  /(?:^|[._-]|(?<=[a-z0-9])(?=[A-Z]))(?:[Cc]onsent|[Aa]gree|[Aa]ttest|[Pp]rivacy|[Ll]egal|[Tt]erms(?![a-z])|[Dd]pa(?![a-z])|[Ss]ign[Oo]ff|[Aa]ccept)/;

/**
 * English wording: first-person agreement, acting for someone else, consent, privacy, an
 * agreement and what a yes or a no means.
 */
export const LEGAL_WORDING_PATTERN =
  /\bI have read\b|\bI've read\b|\bI (?:agree|accept|understand|confirm|authori[sz]e|declare|consent)\b|\bon behalf of\b|consent|privacy|\bterms of (?:service|use|membership)\b|\bdata processing agreement\b|\bagreement\b|\b(?:yes|no) means\b|\b(?:your|their) yes\b/i;

export interface LegalReview {
  /** Locale code → key → who signed that language's translation off, and when. */
  reviewed: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** False positives: keys that look legal but are not, each group with its reason. */
  allow: readonly { why: string; keys: readonly string[] }[];
  /** Key → the ruling that holds it. */
  except: Readonly<Record<string, string>>;
}

/** Whether a key looks like legal or consent text, by its name or its English wording. */
export function looksLegal(key: string, english: string): boolean {
  return LEGAL_KEY_PATTERN.test(key) || LEGAL_WORDING_PATTERN.test(english);
}

/** Every source key that looks like legal or consent text. */
export function legalCandidates(source: Catalog): string[] {
  return Object.keys(source).filter((k) => looksLegal(k, source[k] ?? ""));
}

/**
 * The keys that look legal and that `target` (the catalogue of locale `code`) carries with words
 * other than English, minus those the review clears. A machine-translated catalogue has none.
 */
export function unclearedLegalTranslations(
  source: Catalog,
  target: Catalog,
  code: string,
  review: LegalReview,
): string[] {
  const allowed = new Set(review.allow.flatMap((g) => g.keys));
  const reviewed = review.reviewed[code] ?? {};
  return legalCandidates(source).filter(
    (k) =>
      Object.hasOwn(target, k) &&
      target[k] !== source[k] &&
      !allowed.has(k) &&
      !Object.hasOwn(review.except, k) &&
      !Object.hasOwn(reviewed, k),
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const stringRecord = (v: unknown, where: string): Record<string, string> => {
  if (!isRecord(v)) throw new Error(`${where} is not an object`);
  const out: Record<string, string> = {};
  for (const [k, s] of Object.entries(v)) {
    if (typeof s !== "string") throw new Error(`${where}.${k} is not a string`);
    out[k] = s;
  }
  return out;
};

/** Reads `legal-detector.json`, refusing any other shape. */
export function parseLegalReview(v: unknown): LegalReview {
  if (!isRecord(v)) throw new Error("legal-detector.json is not an object");
  if (!isRecord(v.reviewed)) throw new Error("reviewed is not an object");
  const reviewed: Record<string, Record<string, string>> = {};
  for (const [code, keys] of Object.entries(v.reviewed))
    reviewed[code] = stringRecord(keys, `reviewed.${code}`);
  if (!Array.isArray(v.allow)) throw new Error("allow is not a list");
  const allow = v.allow.map((g: unknown, i) => {
    if (!isRecord(g) || typeof g.why !== "string" || !Array.isArray(g.keys))
      throw new Error(`allow[${i}] needs why and keys`);
    const keys = g.keys.map((k: unknown) => {
      if (typeof k !== "string") throw new Error(`allow[${i}] has a key that is not a string`);
      return k;
    });
    return { why: g.why, keys };
  });
  return { reviewed, allow, except: stringRecord(v.except, "except") };
}

/**
 * The catalogues whose own words for legal and consent text are approved: English (the source) and
 * Arabic (the owner-approved legal bundle v1.0.x). Every other catalogue is machine-translated with
 * no native sign-off recorded, so it carries none of the keys `legalFallbackKeys` lists.
 */
export const APPROVED_LEGAL_LOCALES = ["en", "ar"] as const;

/** The first line of `legal-fallback.keys`: the locales that may carry the listed keys. */
export const LEGAL_FALLBACK_APPROVED_LINE = `# approved: ${APPROVED_LEGAL_LOCALES.join(" ")}`;

/**
 * The keys deliberately absent from every catalogue that is not approved (ACA-2987): each source
 * key the detector flags (it looks legal by its name or its English wording and the review neither
 * allows nor excepts it), together with `configured`, the keys `check.config.json` `legalTexts`
 * names (`legalTextKeys`), which hold legal text the detector's words miss (an acknowledged notice,
 * community rules). Only keys of `source`. `namespaces` adds the other catalogues the detector
 * scans (name → its English source, such as `desktop` → `apps/academorix/console/src/constants/desktop-strings/en.json`):
 * each flagged key of one is listed as `<name>:<dotted key>` (`namespacedLegalKeys`). Sorted by code
 * unit, so the generated file is stable.
 */
export function legalFallbackKeys(
  source: Catalog,
  review: LegalReview,
  configured: readonly string[] = [],
  namespaces: Readonly<Record<string, Catalog>> = {},
): string[] {
  const allowed = new Set(review.allow.flatMap((g) => g.keys));
  const flagged = legalCandidates(source).filter(
    (k) => !allowed.has(k) && !Object.hasOwn(review.except, k),
  );
  const inSource = configured.filter((k) => Object.hasOwn(source, k));
  const other = Object.entries(namespaces).flatMap(([ns, catalog]) =>
    namespacedLegalKeys(ns, catalog, review),
  );
  return [...new Set([...flagged, ...inSource, ...other])].sort();
}

/** The separator of a namespaced entry in `legal-fallback.keys`: `desktop:console.desktop.menu.privacy`. */
export const LEGAL_NAMESPACE_SEPARATOR = ":";

/** A namespaced entry's name and key, or a null name for a key of the main catalogue (en.json). */
export function splitLegalFallbackKey(entry: string): { ns: string | null; key: string } {
  const at = entry.indexOf(LEGAL_NAMESPACE_SEPARATOR);
  return at < 0 ? { ns: null, key: entry } : { ns: entry.slice(0, at), key: entry.slice(at + 1) };
}

/**
 * The review as it applies to the catalogue named `ns`: `legal-detector.json` clears a key of that
 * catalogue under its namespaced name (`desktop:console.desktop.menu.terms`), so only those entries
 * count there, without the prefix.
 */
export function reviewForNamespace(review: LegalReview, ns: string): LegalReview {
  const prefix = `${ns}${LEGAL_NAMESPACE_SEPARATOR}`;
  const strip = (keys: readonly string[]) =>
    keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  const pick = (r: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(r)
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => [k.slice(prefix.length), v]),
    );
  const reviewed: Record<string, Record<string, string>> = {};
  for (const [code, keys] of Object.entries(review.reviewed)) reviewed[code] = pick(keys);
  return {
    reviewed,
    allow: review.allow
      .map((g) => ({ why: g.why, keys: strip(g.keys) }))
      .filter((g) => g.keys.length > 0),
    except: pick(review.except),
  };
}

/**
 * The flagged keys of the catalogue named `ns` (English `source`), each as `<ns>:<dotted key>`:
 * what it looks legal by its name or its English wording, minus what the review clears for `ns`.
 */
export function namespacedLegalKeys(ns: string, source: Catalog, review: LegalReview): string[] {
  return legalFallbackKeys(source, reviewForNamespace(review, ns)).map(
    (k) => `${ns}${LEGAL_NAMESPACE_SEPARATOR}${k}`,
  );
}

/** The listed keys of the catalogue named `ns` (`null`: the main catalogue), without the prefix. */
export function legalFallbackKeysOf(keys: readonly string[], ns: string | null): string[] {
  return keys
    .map(splitLegalFallbackKey)
    .filter((e) => e.ns === ns)
    .map((e) => e.key);
}

/**
 * The text of `legal-fallback.keys`: the approved line first, the comment lines (each starts with
 * `#`), then one key per line, sorted, ending with a newline.
 */
export function renderLegalFallbackKeys(
  keys: readonly string[],
  comments: readonly string[],
): string {
  return [LEGAL_FALLBACK_APPROVED_LINE, ...comments.map((c) => `# ${c}`.trimEnd()), ...keys]
    .join("\n")
    .concat("\n");
}

/** Reads `legal-fallback.keys`: the approved locales and the listed keys, refusing another shape. */
export function parseLegalFallbackKeys(text: string): { approved: string[]; keys: string[] } {
  const lines = text.split("\n").map((l) => l.trim());
  const first = lines.find((l) => l !== "");
  if (first === undefined || !first.startsWith("# approved: "))
    throw new Error('legal-fallback.keys: the first line must be "# approved: <locales>"');
  const approved = first.slice("# approved: ".length).split(/\s+/).filter(Boolean);
  const keys = lines.filter((l) => l !== "" && !l.startsWith("#"));
  return { approved, keys };
}

/** The listed keys a catalogue carries at all (one that is not approved should carry none). */
export function presentLegalFallbackKeys(keys: readonly string[], target: Catalog): string[] {
  return keys.filter((k) => Object.hasOwn(target, k));
}
