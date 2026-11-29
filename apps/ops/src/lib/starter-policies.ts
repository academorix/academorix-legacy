/*
 * The Starter policies screen's pure helpers (move 6). A starter text is a template: the words in
 * braces are filled from the academy's own facts by the server (tenancy). The preview here uses a
 * sample academy so the operator reads the text as an academy would; the server decides what is
 * valid and what is served.
 */

/** The sample academy the preview fills the words from. */
export const SAMPLE_FACTS: Readonly<Record<string, string>> = {
  academyName: "Northside Football Academy",
  inCountry: " in United Arab Emirates",
  currency: "AED",
  contactLine: "Questions about this policy: hello@northside.example.",
};

const WORD = /\{([A-Za-z]+)\}/g;

/** The template with its known words filled from the sample academy; an unknown word stays as typed. */
export function previewOf(template: string): string {
  return template.replace(WORD, (whole, name: string) => SAMPLE_FACTS[name] ?? whole);
}

/** Words in braces the server does not fill (it refuses them; this says so before saving). */
export function unknownWords(template: string, known: readonly string[]): string[] {
  const bad = new Set<string>();
  for (const m of template.matchAll(WORD)) if (!known.includes(m[1]!)) bad.add(m[1]!);
  return [...bad];
}

/** Whether the text a kind serves comes from an approved version or from the code's seed. */
export const servingOf = (k: { active: unknown | null }): "approved" | "seed" =>
  k.active ? "approved" : "seed";

/** What an editor opens with: the waiting draft, else the approved text, else the built-in seed. */
export function startText(k: {
  draft: { body: string } | null;
  active: { body: string } | null;
  seed: string;
}): string {
  return k.draft?.body ?? k.active?.body ?? k.seed;
}
