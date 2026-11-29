// The generated Encore client's method binds, dropped from the console build (bundle budget, row 3.8).
//
// `encore gen client` writes a constructor per service client that binds every endpoint method
// (`this.listAthletes = this.listAthletes.bind(this)`): ~1,100 lines, ~8 KiB gzip of the first
// load. The binds only matter when a method is taken off its client and called later
// (`const f = enc.people.listAthletes; f()`). Console code never does that: every call is a
// method call on the service client (`c.enc.people.listAthletes(…)`), and the generated code
// itself never reads a method off `this` either. So the build drops the binds and the methods stay
// on the prototype. `scripts/__tests__/encore-binds.test.mjs` keeps console and package sources from letting one leave its client.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** One generated bind line: `this.<m> = this.<m>.bind(this)` (its line break is kept). */
const BIND_LINE = /^[ \t]*this\.(\w+) = this\.\1\.bind\(this\)[ \t]*$/gm;

/**
 * The generated client this applies to: the barrel and its per-service files (`generated/encore/`,
 * where the service clients and their binds are). Any other module is left alone.
 */
export const isEncoreClient = (id: string): boolean =>
  /[\\/]generated[\\/](?:encore-client|encore[\\/]\w+)\.ts(\?.*)?$/.test(id);

/** The generated client without its constructor binds (blank lines left, so source maps hold). */
export function stripServiceBinds(code: string): string {
  return code.replace(BIND_LINE, "");
}

/**
 * The names that hold the generated client in `src`: `enc` (the routes' `c.enc`) in a file that
 * imports the generated client or reads `….enc`, a parameter or field typed `Client`, and a
 * variable assigned `….enc` or `new Client(…)`. (Elsewhere `enc` is usually a TextEncoder.)
 */
function clientNames(src: string): string[] {
  const usesClient = /generated\/encore-client|\w\s*\??\.\s*enc\b/.test(src);
  const names = new Set(usesClient ? ["enc"] : []);
  for (const m of src.matchAll(/\b(\w+)\s*\??:\s*Client\b/g)) names.add(m[1]!);
  for (const m of src.matchAll(/\b(\w+)\s*=\s*(?:await\s+)?(?:[\w.]*\.enc\s*[;\n]|new Client\()/g))
    names.add(m[1]!);
  return [...names];
}

/**
 * Places in `src` where a method could leave its service client, so it would need its bind: the
 * only allowed use of a service client is calling a method on it in place
 * (`enc.<service>.<method>(…)` or `?.(…)`). Found, as `line: text`:
 * - a method not called there (passed, stored, `.bind`): `run(enc.people.list, q)`;
 * - a service client leaving the expression (alias, argument, return):
 *   `const p = c.enc.people` (then `queryFn: p.listAthletes`), `fn(c.enc.people)`;
 * - bracket access to a service or method: `c.enc["people"]`, `enc.people[m]`;
 * - destructuring the client or a service client: `const { people } = c.enc`.
 * Passing the whole client on (`uploadFile(c.enc, …)`) is fine: the receiving parameter is typed
 * `Client`, so its own uses are checked under its name.
 */
export function detachedClientMethods(src: string): string[] {
  const out: string[] = [];
  const lineOf = (i: number) => src.slice(0, i).split("\n").length;
  const flag = (i: number, text: string) => out.push(`${lineOf(i)}: ${text.trim()}`);
  for (const n of clientNames(src)) {
    const at = (re: string) => new RegExp(`(?<![\\w$])${n}${re}`, "g");
    // The client followed by `.service` / `?.service`, then whatever comes next.
    for (const m of src.matchAll(
      at(String.raw`\s*\??\.\s*(\w+)\s*(\??\.\s*(\w+)\s*)?(\?\.\(|\S)?`),
    )) {
      const [text, , methodPart, , next] = m;
      if (methodPart === undefined) {
        // `enc.people` then not `.` / `?.`: the service client escapes (or is indexed).
        flag(m.index!, text);
      } else if (next !== "(" && next !== "?.(") flag(m.index!, text);
    }
    for (const m of src.matchAll(at(String.raw`\s*(\??\.\s*\w+\s*)?\[`))) flag(m.index!, m[0]);
    for (const m of src.matchAll(
      new RegExp(
        String.raw`\}\s*=\s*(?:await\s+)?[\w.]*(?<![\w$])${n}\s*(?:\??\.\s*\w+\s*)?[;\n)]`,
        "g",
      ),
    ))
      flag(m.index!, m[0]);
  }
  return [...new Set(out)];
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
