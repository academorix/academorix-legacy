import type { SiteLocale } from "./site";
import { SITE_LOCALE_INFO } from "./site-locales";

/*
 * A small reader of ICU message strings, for the fifteen languages (a TypeScript port of the design
 * lane's checker, NOTES/lang15/tools/icu.py, so Ops, the word catalogue and the tests apply the same
 * rules the translation wave was checked with): finds the arguments, their kinds and the plural /
 * select branches, then checks a translation against its English source.
 *
 * What it asks of a translation:
 *   - it parses (braces balance, every argument closes)
 *   - the same argument names with the same kinds as the source (a plain `{name}` stays plain, a
 *     plural stays a plural)
 *   - every plural has an `other` branch and uses only the categories its language has (CLDR:
 *     Chinese `other`; Russian one few many other; Arabic zero one two few many other ...); a
 *     category the language has and the text lacks is a warning, not an error (a language with more
 *     than two forms)
 *
 * The site's own phrases are key-per-plural-form (`org.title.few`) and rarely hold ICU, but family
 * emails, policy templates and anything pasted from the console's catalogue may; the check is cheap.
 */

/** One argument: `{name}`, `{name, number}` or `{count, plural, one {…} other {…}}`. */
export interface IcuArg {
  name: string;
  /** `plain`, `plural`, `select`, `selectordinal`, or a format word (`number`, `date` …). */
  kind: string;
  /** The branches of a plural / select, each holding the arguments nested in it. */
  branches: Record<string, IcuArg[]> | null;
}

export interface IcuParse {
  args: IcuArg[];
  errors: string[];
}

/** Match `re` (a sticky pattern) at `at`; the match or null. */
function at(re: RegExp, s: string, pos: number): RegExpExecArray | null {
  const r = new RegExp(re.source, "y");
  r.lastIndex = pos;
  return r.exec(s);
}

/** Read a message's arguments and the errors in its braces. */
export function parseIcu(s: string): IcuParse {
  const errors: string[] = [];
  const block = (start: number, top: boolean): [IcuArg[], number] => {
    const args: IcuArg[] = [];
    let i = start;
    while (i < s.length) {
      const c = s[i]!;
      // ICU quoting: '{' '}' and '' are literal.
      if (c === "'" && i + 1 < s.length && "{}'".includes(s[i + 1]!)) {
        const j = s[i + 1] !== "'" ? s.indexOf("'", i + 1) : i + 1;
        i = (j > 0 ? j : s.length - 1) + 1;
        continue;
      }
      if (c === "}") {
        if (top) errors.push("unbalanced }");
        return [args, i];
      }
      if (c === "{") {
        let j = i + 1;
        const m = at(/\s*([\w.-]+)\s*/, s, j);
        if (!m) {
          errors.push("empty argument");
          i += 1;
          continue;
        }
        const name = m[1]!;
        j += m[0].length;
        if (j < s.length && s[j] === "}") {
          args.push({ name, kind: "plain", branches: null });
          i = j + 1;
          continue;
        }
        if (j < s.length && s[j] === ",") {
          const m2 = at(/,\s*(\w+)\s*/, s, j);
          const kind = m2 ? m2[1]! : "?";
          j += m2 ? m2[0].length : 1;
          if (kind === "plural" || kind === "select" || kind === "selectordinal") {
            if (j < s.length && s[j] === ",") j += 1;
            const branches: Record<string, IcuArg[]> = {};
            while (j < s.length) {
              const m3 = at(/\s*(offset:\d+\s*)?(=?\w+)\s*\{/, s, j);
              if (!m3) break;
              const cat = m3[2]!;
              j += m3[0].length;
              const [sub, end] = block(j, false);
              branches[cat] = sub;
              j = end;
              if (j < s.length && s[j] === "}") j += 1;
              else errors.push("branch not closed");
            }
            const m4 = at(/\s*\}/, s, j);
            if (m4) j += m4[0].length;
            else errors.push("argument not closed");
            args.push({ name, kind, branches });
            i = j;
            continue;
          }
          const k = s.indexOf("}", j);
          if (k < 0) {
            errors.push("argument not closed");
            return [args, s.length];
          }
          args.push({ name, kind, branches: null });
          i = k + 1;
          continue;
        }
        errors.push("bad argument");
        i = j;
        continue;
      }
      i += 1;
    }
    if (!top) errors.push("unbalanced {");
    return [args, i];
  };
  const [args] = block(0, true);
  return { args, errors };
}

/**
 * A comparable outline: `name|kind` for each argument, branch contents flattened (the categories
 * may differ between languages, the arguments inside them may not).
 */
export function icuShape(args: readonly IcuArg[]): Set<string> {
  const out = new Set<string>();
  for (const a of args) {
    out.add(
      `${a.name}|${["plural", "select", "selectordinal", "plain"].includes(a.kind) ? a.kind : "fmt"}`,
    );
    if (a.branches)
      for (const sub of Object.values(a.branches)) for (const x of icuShape(sub)) out.add(x);
  }
  return out;
}

/** The plural arguments with the categories each one names, nested ones included. */
function pluralCategories(args: readonly IcuArg[], acc: { name: string; cats: string[] }[] = []) {
  for (const a of args)
    if (a.branches) {
      if (a.kind === "plural" || a.kind === "selectordinal")
        acc.push({ name: a.name, cats: Object.keys(a.branches) });
      for (const sub of Object.values(a.branches)) pluralCategories(sub, acc);
    }
  return acc;
}

/** What is wrong with a translation, as a stable code (never an echo of the text). */
export type IcuIssueCode =
  | "icu_broken"
  | "icu_placeholders_differ"
  | "icu_plural_other_missing"
  | "icu_plural_form_invalid"
  | "icu_plural_form_missing";

export interface IcuIssue {
  code: IcuIssueCode;
  /** The argument concerned (a plural's name), or the names that differ. */
  names?: string[];
  /** `icu_plural_form_invalid` / `icu_plural_form_missing`: the categories. */
  forms?: string[];
}

export interface IcuCheck {
  /** Must be fixed: the message cannot be shown or would show the wrong thing. */
  errors: IcuIssue[];
  /** Worth a look: a plural form the language has and the text lacks. */
  warnings: IcuIssue[];
}

/**
 * Check `text` (a translation into `locale`) against `source` (the English). Same rules as the
 * translation wave's checker: parse, same arguments and kinds, valid plural categories with `other`.
 */
export function checkIcu(source: string, text: string, locale: SiteLocale): IcuCheck {
  const out: IcuCheck = { errors: [], warnings: [] };
  const s = parseIcu(source);
  const t = parseIcu(text);
  if (t.errors.length && !s.errors.length) {
    out.errors.push({ code: "icu_broken" });
    return out;
  }
  const sa = icuShape(s.args);
  const ta = icuShape(t.args);
  const differ = [...[...sa].filter((x) => !ta.has(x)), ...[...ta].filter((x) => !sa.has(x))].map(
    (x) => x.split("|")[0]!,
  );
  if (differ.length) {
    out.errors.push({ code: "icu_placeholders_differ", names: [...new Set(differ)].sort() });
    return out;
  }
  const valid = SITE_LOCALE_INFO[locale].pluralCategories as readonly string[];
  for (const { name, cats } of pluralCategories(t.args)) {
    const named = cats.filter((c) => !c.startsWith("="));
    if (!named.includes("other"))
      out.errors.push({ code: "icu_plural_other_missing", names: [name] });
    const bad = named.filter((c) => !valid.includes(c));
    if (bad.length) out.errors.push({ code: "icu_plural_form_invalid", names: [name], forms: bad });
    const need = valid.filter((c) => !named.includes(c));
    if (need.length && valid.length > 2)
      out.warnings.push({ code: "icu_plural_form_missing", names: [name], forms: need });
  }
  return out;
}

/** Whether a text holds ICU structure beyond plain `{name}` placeholders (a plural or select). */
export const hasIcuBranches = (text: string): boolean =>
  parseIcu(text).args.some((a) => a.branches !== null);
