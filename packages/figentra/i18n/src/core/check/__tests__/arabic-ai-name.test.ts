/**
 * The AI's name in Arabic (owner, 2 Dec 2026, FIG-88, ACA-2947): «أكاديموريكس AI», the brand in
 * Arabic script and the Latin "AI", in every Arabic text: catalogues, the landing's Arabic content and
 * dictionary, the Help Centre and docs, console, mobile and sites, emails, the AI services' Arabic
 * strings, and the signed AI and consent sentences (the name only). It replaces «ذكاء أكاديموريكس»
 * (the CTO's 2 Dec row) and «ذكاء Academorix الاصطناعي»; a Latin "Academorix AI" inside Arabic text
 * becomes «أكاديموريكس AI» as well. "Assistant" stays «مساعد أكاديموريكس» and the brand alone
 * «أكاديموريكس» (apps/academorix/docs/src/internal/standards/ui.md 5g.9, the Arabic glossary, the
 * brand's logo rules).
 *
 * This walk fails when an Arabic text holds the old Arabic form or the Latin name. What it reads:
 *   - Arabic catalogues (an `ar.json`, a file under an `ar/` folder, `*.ar.json`, `*.ar.mdx`): every
 *     value is Arabic text, so a value that is only the Latin name fails too;
 *   - code and content (`.ts`, `.tsx`, `.mjs`) under `WALKED`: every string value with Arabic letters,
 *     and in the landing's Arabic content (`content/ar/`) every value. Keys (the English source, a
 *     string followed by `:`) and comments are not text a reader sees.
 * Persian, Urdu and the other Arabic-script languages are not Arabic and are not read.
 *
 * Left out, each with its reason (`NOT_WALKED`): the published, versioned legal documents and the
 * landing's generated copy of them (counsel's text, pinned by legal-v1 / legal-v22), the consent
 * texts record (it quotes the old words as history), the design canvases (boards, not product text),
 * and this file and the consent test (they hold the old words as fixtures and baselines).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** The repository root (this file is packages/figentra/i18n/src/core/check/__tests__/). */
const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));

/** The name, as every Arabic text writes it. */
const NAME = "أكاديموريكس AI";

/** What a problem found: the old Arabic form, or the Latin name inside Arabic text. */
type Found = "ذكاء أكاديموريكس" | "Academorix AI";

/** An Arabic letter (punctuation and digits are shared, so they are not counted). */
const AR_LETTER = /[ء-غف-ي]/;
/** Persian, Urdu, Pashto and Kurdish letters, and the zero-width non-joiner Persian writes. */
const NOT_ARABIC = /[‌پچژگیکےںٹڈڑہھ]/;
/** «ذكاء أكاديموريكس», «ذكاء Academorix» (with or without الاصطناعي), with any prefix. */
const OLD_ARABIC = /ذكاء\s+(?:أكاديموريكس|Academorix)/;
const LATIN = /Academorix AI/;

/**
 * The problem in one text, or null. `wholeArabic` marks a text from an Arabic catalogue or the
 * landing's Arabic content, where every value is Arabic text even when it is only the Latin name.
 */
function arabicAiNameProblem(text: string, wholeArabic: boolean): Found | null {
  if (NOT_ARABIC.test(text)) return null;
  const arabic = wholeArabic || AR_LETTER.test(text);
  if (!arabic) return null;
  if (OLD_ARABIC.test(text)) return "ذكاء أكاديموريكس";
  if (LATIN.test(text)) return "Academorix AI";
  return null;
}

/** The values of a JSON catalogue, nested objects and arrays included. */
function jsonValues(node: unknown, out: string[]): string[] {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) for (const v of node) jsonValues(v, out);
  else if (node && typeof node === "object")
    for (const v of Object.values(node)) jsonValues(v, out);
  return out;
}

/**
 * The string values of a code or content file: "..." and `...` literals, minus keys (a literal
 * followed by `:` or `]:`) and literals on a comment line.
 */
function codeValues(src: string): string[] {
  const out: string[] = [];
  const re = /"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const lineStart = src.lastIndexOf("\n", m.index) + 1;
    if (/^\s*(?:\*|\/\/|\/\*)/.test(src.slice(lineStart, m.index))) continue;
    if (/^\s*\]?\s*:(?!\s*[?])/.test(src.slice(m.index + m[0].length))) continue;
    out.push(m[0].slice(1, -1));
  }
  return out;
}

/** The walked roots: code and content that carries Arabic strings of the AI. */
const WALKED = [
  "packages/figentra/i18n/assets/lang",
  "apps/academorix/console/assets/lang",
  "apps/academorix/ops/assets/lang",
  "packages/academorix/domain/assets/lang",
  "apps/academorix/ops/src/constants",
  "apps/academorix/landing/src/constants/marketing/content",
  "apps/academorix/landing/public/i18n",
  "apps/academorix/console/src/constants",
  "apps/academorix/docs/src/constants",
  "apps/academorix/docs/src/content",
  "apps/academorix/pitch/src/content",
  "packages/academorix/domain/src",
  "packages/academorix/emails/src",
  "services/academorix/assistant/src",
  "services/platform/ai/src",
  "services/platform/notifications/src",
];

/** Not walked, each with its reason. */
const NOT_WALKED: readonly { readonly path: RegExp; readonly reason: string }[] = [
  {
    path: /legal-v1\.generated\.ts$/,
    reason: "the published legal v1 text, generated from counsel's documents (legal-v1 test)",
  },
  { path: /\/policies\/legal\/v[0-9.]+\//, reason: "published, versioned legal documents" },
  { path: /\.dc\.html$/, reason: "design canvases: boards, not product text" },
  { path: /\/__tests__\//, reason: "tests hold old words as fixtures and baselines" },
  { path: /\.test\.[cm]?[jt]sx?$/, reason: "tests hold old words as fixtures and baselines" },
];

const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".next", ".turbo", "coverage"]);

/** An Arabic catalogue or Arabic-only document: every value is Arabic text. */
const ARABIC_FILE =
  /(?:^|\/)ar(?:\.json$|\/[^/]+\.(?:json|mdx?)$)|\.ar\.(?:json|mdx?)$|\/content\/ar\//;
/** A catalogue or document of another Arabic-script language. */
const OTHER_SCRIPT_LOCALE = /(?:^|[/._-])(?:fa|ur|ps|ku|ckb|sd|ug)(?:[/._-]|$)/;

function walk(rel: string, out: string[]): void {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return;
  if (statSync(abs).isFile()) {
    out.push(rel);
    return;
  }
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(child, out);
    } else if (/\.(?:json|ts|tsx|mjs|mdx?)$/.test(entry.name)) out.push(child);
  }
}

interface Problem {
  readonly file: string;
  readonly found: Found;
  readonly text: string;
}

/** The problems in one file's text. */
function fileProblems(file: string, src: string): Problem[] {
  const whole = ARABIC_FILE.test(file);
  let texts: string[];
  if (file.endsWith(".json")) {
    try {
      texts = jsonValues(JSON.parse(src), []);
    } catch {
      texts = [];
    }
  } else if (/\.mdx?$/.test(file)) texts = src.split("\n");
  else texts = codeValues(src);
  const problems: Problem[] = [];
  for (const text of texts) {
    const found = arabicAiNameProblem(text, whole);
    if (found) problems.push({ file, found, text: text.slice(0, 120) });
  }
  return problems;
}

/**
 * The published legal v1 sentences (counsel's text, pinned by legal-v1): the landing's Arabic
 * dictionary carries them too, so its values that are one of them are left out like their source.
 */
const LEGAL_V1 = "apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts";

function repoProblems(): Problem[] {
  const files: string[] = [];
  for (const root of WALKED) walk(root, files);
  const legal = existsSync(join(ROOT, LEGAL_V1))
    ? new Set(codeValues(readFileSync(join(ROOT, LEGAL_V1), "utf8")).map((t) => t.slice(0, 120)))
    : new Set<string>();
  const problems: Problem[] = [];
  for (const file of files) {
    if (NOT_WALKED.some((n) => n.path.test(file)) || OTHER_SCRIPT_LOCALE.test(file)) continue;
    const src = readFileSync(join(ROOT, file), "utf8");
    if (!/ذكاء|Academorix AI/.test(src)) continue;
    problems.push(...fileProblems(file, src).filter((p) => !legal.has(p.text)));
  }
  return problems;
}

describe("the AI's name in Arabic is «أكاديموريكس AI» (owner, 2 Dec 2026, FIG-88, ACA-2947)", () => {
  it("no Arabic text holds «ذكاء أكاديموريكس», «ذكاء Academorix» or a Latin 'Academorix AI'", () => {
    const problems = repoProblems();
    expect(
      problems.map((p) => `${p.file}: ${p.found}: ${p.text}`),
      `write ${NAME} (ui.md 5g.9 "The product names in Arabic")`,
    ).toEqual([]);
  });

  it("walks the catalogues and the landing's Arabic content (the walk is not empty)", () => {
    const files: string[] = [];
    for (const root of WALKED) walk(root, files);
    expect(files).toContain("packages/figentra/i18n/assets/lang/ar.json");
    expect(files.some((f) => f.includes("/content/ar/"))).toBe(true);
  });
});

describe("the guard fails on the old forms (fixtures)", () => {
  it("flags the old Arabic form, with or without الاصطناعي and with a prefix", () => {
    expect(arabicAiNameProblem("كتبه ذكاء أكاديموريكس", false)).toBe("ذكاء أكاديموريكس");
    expect(arabicAiNameProblem("يجوز لذكاء Academorix الاصطناعي استخدام", false)).toBe(
      "ذكاء أكاديموريكس",
    );
    expect(arabicAiNameProblem("اسأل ذكاء أكاديموريكس", false)).toBe("ذكاء أكاديموريكس");
  });

  it("flags a Latin 'Academorix AI' inside Arabic text, and alone in an Arabic catalogue", () => {
    expect(arabicAiNameProblem("يجيب Academorix AI بهذه اللغة.", false)).toBe("Academorix AI");
    expect(arabicAiNameProblem("Academorix AI", true)).toBe("Academorix AI");
  });

  it("passes the new name, the Assistant, the brand, English and Persian", () => {
    expect(arabicAiNameProblem("كتبه أكاديموريكس AI", false)).toBeNull();
    expect(arabicAiNameProblem("يجوز لأكاديموريكس AI استخدام بياناتك", false)).toBeNull();
    expect(arabicAiNameProblem("اسأل مساعد أكاديموريكس", false)).toBeNull();
    expect(arabicAiNameProblem("مرحباً بك في أكاديموريكس", false)).toBeNull();
    expect(arabicAiNameProblem("الذكاء الاصطناعي متوقف", false)).toBeNull();
    expect(arabicAiNameProblem("Written by Academorix AI", false)).toBeNull();
    expect(arabicAiNameProblem("نوشته‌شده توسط Academorix AI", false)).toBeNull();
  });

  it("reads a catalogue's values, never its keys; a content file's values, never keys or comments", () => {
    const catalogue = JSON.stringify({ "console.ai.mark": "Academorix AI", ok: NAME });
    expect(fileProblems("packages/figentra/i18n/assets/lang/ar.json", catalogue)).toHaveLength(1);
    const content = [
      '/** The site assistant "Ask Academorix AI". */',
      "export const X = {",
      '  "Ask Academorix AI": "اسأل ذكاء أكاديموريكس",',
      '  "Academorix AI is answering": "يُجيب أكاديموريكس AI",',
      "  [`If an academy turns Academorix AI on`]: `إذا فعّلت الأكاديمية أكاديموريكس AI`,",
      "};",
    ].join("\n");
    const found = fileProblems(
      "apps/academorix/landing/src/constants/marketing/content/ar/x.ts",
      content,
    );
    expect(found.map((p) => p.text)).toEqual(["اسأل ذكاء أكاديموريكس"]);
  });
});
