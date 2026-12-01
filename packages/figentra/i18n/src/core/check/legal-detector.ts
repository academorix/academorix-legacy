/**
 * The legal-text detector (CTO ruling of 29 Nov 2026: a machine-translated catalogue never carries
 * legal or consent text). It does not read `check.config.json` `legalTexts`: it looks at every
 * catalogue key on its own, by the key's name and by its English wording, so a new consent or
 * acceptance text is caught even when nobody listed it. A flagged key may carry words other than
 * English in a machine-translated catalogue only when `legal-detector.json` clears it: reviewed
 * (that language's translation was signed off), allow (a false positive, with the reason) or
 * except (held by a ruling).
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
