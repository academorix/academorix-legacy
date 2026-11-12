/*
 * The help corpus (docs/plans/ai-assistant-phases-2026-11-11.md item 7, C9), the pure part: the
 * in-product help text (`help.page.<id>.*`: title, overview, how-to steps, FAQ; and
 * `help.field.<form>.<field>`) of one i18n catalog, as one plain-text reference the engine sends
 * as a cached system block for how-to questions. Public product help only: no academy records,
 * no tenant data, no strings with an unfilled {placeholder}. The marketing site's pages are
 * page-builder documents computed in TypeScript and are not part of it (yet).
 *
 * services/scripts/help-corpus-gen.ts writes generated/help-corpus.ts from the three catalogs;
 * help-corpus.test.ts fails when that file is stale.
 */

export const HELP_LOCALES = ["en", "ar", "ru"] as const;
export type HelpLocale = (typeof HELP_LOCALES)[number];

/** The engine takes at most 120 000 characters of reference text per step. */
export const HELP_CORPUS_MAX = 120_000;

const PLACEHOLDER = /\{[A-Za-z0-9_]+\}/;

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t && !PLACEHOLDER.test(t) ? t : null;
};

/** Natural order for keys that end in a number ("s2" before "s10"). */
const byNumber = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** Section labels stay in English in every locale: the model reads them, people never do. */
const l = { steps: "How to", q: "Q", a: "A", fields: "Form fields" } as const;

/**
 * One catalog's help text as plain-text sections (one per help page, then the form fields).
 * `exclude` drops any text holding special-category words (checks.ts `specialTerms`): a page
 * whose title holds one is left out whole, any other line on its own — so the help never brings
 * health or safeguarding vocabulary into a turn the output checks would then hold.
 */
export function buildHelpCorpus(
  catalog: Record<string, unknown>,
  exclude: (text: string) => boolean = () => false,
): string {
  const ok = (t: string | undefined): t is string => !!t && !exclude(t);
  const pages = new Map<string, Map<string, string>>();
  const fields: [string, string][] = [];
  for (const [key, value] of Object.entries(catalog)) {
    const text = clean(value);
    if (!text) continue;
    if (key.startsWith("help.page.")) {
      const [id, ...rest] = key.slice("help.page.".length).split(".");
      if (!id || !rest.length) continue;
      const page = pages.get(id) ?? new Map<string, string>();
      page.set(rest.join("."), text);
      pages.set(id, page);
    } else if (key.startsWith("help.field.")) {
      const parts = key.slice("help.field.".length).split(".");
      if (parts.length === 2 && ok(text)) fields.push([parts.join(" · "), text]);
    }
  }
  const out: string[] = [];
  for (const id of [...pages.keys()].sort(byNumber)) {
    const p = pages.get(id)!;
    const title = p.get("title");
    if (!ok(title)) continue; // UI strings (tab names, buttons), or a special-category page
    const keys = [...p.keys()].sort(byNumber);
    const lines = [`## ${title}`];
    for (const k of keys.filter((k) => k.startsWith("overview."))) {
      const t = p.get(k);
      if (ok(t)) lines.push(t);
    }
    const steps = keys.filter((k) => k.startsWith("howTo.")).map((k) => p.get(k));
    const shown = steps.filter(ok);
    if (shown.length) lines.push(`${l.steps}: ${shown.join(" / ")}`);
    for (const k of keys.filter((k) => k.startsWith("faq.") && k.endsWith(".q"))) {
      const q = p.get(k);
      const a = p.get(`${k.slice(0, -2)}.a`);
      if (ok(q) && ok(a)) lines.push(`${l.q}: ${q} ${l.a}: ${a}`);
    }
    if (lines.length > 1) out.push(lines.join("\n"));
  }
  if (fields.length)
    out.push(
      [
        `## ${l.fields}`,
        ...fields.sort((a, b) => byNumber(a[0], b[0])).map(([k, t]) => `${k}: ${t}`),
      ].join("\n"),
    );
  return out.join("\n\n").slice(0, HELP_CORPUS_MAX);
}

// --- when the help goes with a question ------------------------------------------------------------

/**
 * Whether a question asks how to use the app (EN / AR / RU), so the help block is worth sending.
 * A cheap, local guess: no model call; a miss only means the answer comes without the help text.
 */
export function looksLikeHowTo(question: string): boolean {
  const q = question.toLowerCase();
  return [
    /\bhow (do|can|should|to)\b/,
    /\bwhere (do|can|is|are|does)\b/,
    /\bwhat does .+ (mean|do)\b/,
    /\b(can i|is it possible to|steps? to|help me (set up|create|add|find))\b/,
    /\b(set up|setup|turn on|turn off|enable|disable|invite)\b/,
    /(كيف|أين|اين|ما معنى|هل يمكنني|خطوات|إعداد|تفعيل|إيقاف|دعوة)/,
    /(как |где |что означает|можно ли|шаги|настро|включить|отключить|пригласить)/,
  ].some((r) => r.test(q));
}
