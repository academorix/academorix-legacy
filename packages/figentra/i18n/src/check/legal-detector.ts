/**
 * The legal-text detector (CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries
 * legal or consent text). It looks at every catalogue key on its own, by the key's name and by its
 * English wording, so a new consent or acceptance text is caught even when nobody listed it. A
 * flagged key may carry words other than English in a machine-translated catalogue only when
 * `legal-detector.json` clears it: reviewed (that language's translation was signed off), allow (a
 * false positive, with the reason) or except (held by a ruling).
 *
 * Backported to main by ACA-2987 (hotfix #5) from development, where the rules were written: the
 * key and wording patterns, the review file and `unclearedLegalTranslations` are development's.
 * Main adds `legal-fallback.keys`: the keys the detector flags, generated from these rules
 * (`scripts/legal-fallback-keys.mjs`), absent from every catalogue that is not approved, so the
 * reader there sees the approved English through the translator's fallback. The desktop app's own
 * catalogue (`apps/console/src/desktop-strings`) is scanned too: its flagged keys are listed as
 * `desktop:<key>` (`legalNamespaces` in check.config.json names each namespace catalogue).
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
 * Every source key the detector flags: it looks legal by its name or its English wording and the
 * review neither allows nor excepts it. Sorted by code unit, so the generated file is stable.
 */
export function legalFallbackKeys(source: Catalog, review: LegalReview): string[] {
  const allowed = new Set(review.allow.flatMap((g) => g.keys));
  return legalCandidates(source)
    .filter((k) => !allowed.has(k) && !Object.hasOwn(review.except, k))
    .sort();
}

/**
 * A namespace catalogue's key as `legal-fallback.keys` lists it: `<namespace>:<key>`
 * (`desktop:console.desktop.welcome.privacy.title`). A key of the main catalogue has no prefix.
 */
export const namespacedLegalKey = (namespace: string, key: string): string => `${namespace}:${key}`;

/**
 * Every key the detector flags in the main catalogue (`source`) and in each namespace catalogue
 * (`namespaces`: namespace → its English source, such as the desktop app's
 * `apps/console/src/desktop-strings/en.json` under `desktop`), the namespace keys prefixed
 * `<namespace>:`. Sorted by code unit, so the generated file is stable.
 */
export function allLegalFallbackKeys(
  source: Catalog,
  namespaces: Readonly<Record<string, Catalog>>,
  review: LegalReview,
): string[] {
  const keys = legalFallbackKeys(source, review);
  for (const [namespace, english] of Object.entries(namespaces))
    for (const key of legalFallbackKeys(english, review))
      keys.push(namespacedLegalKey(namespace, key));
  return keys.sort();
}

/**
 * The listed keys of one catalogue, without their prefix: the main catalogue's (no namespace)
 * when `namespace` is undefined, else those listed as `<namespace>:<key>`.
 */
export function legalFallbackKeysIn(keys: readonly string[], namespace?: string): string[] {
  if (namespace === undefined) return keys.filter((k) => !k.includes(":"));
  const prefix = `${namespace}:`;
  return keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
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
