// The generated Encore client's method binds, dropped from the console build (bundle budget, row 3.8).
//
// `encore gen client` writes a constructor per service client that binds every endpoint method
// (`this.listAthletes = this.listAthletes.bind(this)`): ~1,100 lines, ~8 KiB gzip of the first
// load. The binds only matter when a method is taken off its client and called later
// (`const f = enc.people.listAthletes; f()`). Console code never does that: every call is a
// method call on the service client (`c.enc.people.listAthletes(…)`), and the generated code
// itself never reads a method off `this` either. So the build drops the binds and the methods stay
// on the prototype. `scripts/encore-binds.test.mjs` keeps the console's sources from detaching one.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** One generated bind line: `this.<m> = this.<m>.bind(this)` (its line break is kept). */
const BIND_LINE = /^[ \t]*this\.(\w+) = this\.\1\.bind\(this\)[ \t]*$/gm;

/** The generated client this applies to (any other module is left alone). */
export const isEncoreClient = (id: string): boolean =>
  /[\\/]generated[\\/]encore-client\.ts(\?.*)?$/.test(id);

/** The generated client without its constructor binds (blank lines left, so source maps hold). */
export function stripServiceBinds(code: string): string {
  return code.replace(BIND_LINE, "");
}

/**
 * Places in `src` that take a method off a service client instead of calling it:
 * `enc.<service>.<method>` not followed by `(` (passed, stored, `.bind`), and destructuring a
 * service client (`const { m } = enc.<service>`). Each is a `line: text` string.
 */
export function detachedClientMethods(src: string): string[] {
  const out: string[] = [];
  const lineOf = (i: number) => src.slice(0, i).split("\n").length;
  for (const m of src.matchAll(/\benc\s*\.\s*\w+\s*\.\s*(\w+)\s*(\S)/g))
    if (m[2] !== "(") out.push(`${lineOf(m.index!)}: ${m[0]}`);
  for (const m of src.matchAll(/\}\s*=\s*[\w.]*\benc\s*\.\s*\w+\s*[;\n)]/g))
    out.push(`${lineOf(m.index!)}: ${m[0].trim()}`);
  return out;
}

/** Every non-test .ts / .tsx source under `dirs` (node_modules and generated code skipped). */
export function clientCallers(dirs: readonly string[]): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "generated" || name === "dist") continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.(test|fit)\./.test(name))
        out.push({ file: p, src: readFileSync(p, "utf8") });
    }
  };
  for (const d of dirs) walk(d);
  return out;
}
