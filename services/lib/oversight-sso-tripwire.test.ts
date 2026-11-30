import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Oversight tripwire (CTO ruling a, 28 Nov 2026; tightened in auth realm r3). A record that names a
 * person opens only after a fresh single sign-on confirmation (board AuthRealmStates F), and the
 * server is what refuses: lib/step-up.ts `requireFreshSsoStepUp`. The Oversight service
 * (`services/oversight`) is not on this base yet, so no endpoint can call it today. This test
 * PASSES while `services/oversight` is absent, and FAILS as soon as it exists and any of its
 * named-record endpoints is missing or does not call `requireFreshSsoStepUp`.
 *
 * How it finds the named-record paths: the Oversight contract is the source of truth. Its route
 * table (packages/academorix/oversight-api/src/http/routes.ts, `OVERSIGHT_ROUTES`) gives every
 * method a block `<method>: { verb, path, …, stepUp, …, service }`. Every block with
 * `stepUp: "named_record"` and `service: "oversight"` is a named-record path (today
 * `getRequestView`, `openRequestView`, `openEvidenceDocument`, `openAcademyDocument` and the one
 * before them). The test reads those blocks as text (no import, so it needs no package build).
 *
 * Then, in every `.ts` file under services/oversight (tests and generated files left out), with
 * comments stripped first (a guard in a comment is no guard):
 *   - each Encore endpoint is one `api(…)` / `api.<kind>(…)` call (`api.raw`, `api.streamIn`,
 *     `api.streamOut`, `api.streamInOut` or any other kind that carries a `path:`, type arguments
 *     allowed), read to its closing parenthesis;
 *   - its `path:` and `method:` are read in either quote style (or a plain template literal); a
 *     call matches a named-record route by path and verb (no verb, or `"*"`, matches every verb;
 *     another verb on the same path, a list beside a named-record create, is no named record);
 *     paths are compared with every `:name`, `*name` and `!name` segment reduced to one
 *     placeholder, because Encore serves the same URL whatever a parameter is called (r4c-22d f1);
 *   - EVERY named-record route must be declared by some such call, and EACH declaring call must
 *     call `requireFreshSsoStepUp(` inside its own parentheses: two endpoints in one file are judged
 *     apart, and a guard elsewhere in the file doesn't count. The guard is looked for with every
 *     string and template literal blanked too (auth realm r4): a guard only inside a string is no
 *     guard (the verifier's variant G).
 * A named-record path services/oversight doesn't declare fails too: either the paths changed shape
 * (update this test) or the endpoint isn't built yet (then it isn't built with the guard).
 *
 * Limits of a text check (for the CTO, auth realm r4): a guard inside a closure that is never
 * called (variant H), or inside a branch that never runs (`if (false)`, variant I), still passes.
 * Only a review or a runtime test of the endpoint catches those.
 *
 * Not built yet (CTO option A, r4c-22d, 30 Nov 2026; the CTO's explicit exception to the no-skips
 * rule): the five named-record routes are unbuilt, not unguarded. Building them, guarded, is
 * ACA-2880 (HIGH; it waits on platform/files accepting an owner that isn't a tenant). Until then
 * each route's own case is skipped with its reason (`ACA_2880_PENDING`), one case per route, and
 * every other check stays live:
 *   - a declared named-record endpoint must call `requireFreshSsoStepUp`, pending or not;
 *   - a named-record route that is not pending must be declared (a new one in the contract fails);
 *   - a pending route that becomes declared FAILS ("ACA-2880 route X is declared: remove its
 *     skip"), so the change that builds a route takes it out of `ACA_2880_PENDING`, which turns its
 *     case back on, in the same change;
 *   - a pending entry that is not a named-record route of the contract fails (no stale skip).
 *
 * "Declared" fails closed on the path itself (r4c-22d f2, D2): with every named-record route
 * pending, a declaration the `api(…)` reader can't see would leave the suite green. So the pending
 * check reads every non-test `.ts` / `.tsx` / `.mts` file under services/ (any service folder:
 * Encore routes paths globally), comments stripped, and any string or plain template literal whose
 * path shape is a pending route's counts as declaring it, whatever declares it (an aliased or
 * namespace import of `api`, a path held in a const, a `.tsx` file). The one literal left out is
 * the own `path:` of an `api(…)` call the reader sees naming another verb explicitly (a list beside
 * a pending create). Once a route counts as declared its skip must go, and its own case then
 * catches "not declared" or "no requireFreshSsoStepUp". A path built at run time (concatenated, or
 * a template with `${…}`) is not a literal and is not seen.
 */

const repo = path.resolve(import.meta.dirname, "../..");
const ROUTES = path.join(repo, "packages/academorix/oversight-api/src/http/routes.ts");
const SERVICE = path.join(repo, "services/oversight");
const SERVICES = path.join(repo, "services");

interface Route {
  method: string;
  /** The HTTP verb (`GET`, `POST` …). */
  verb: string;
  path: string;
}

/** The named-record routes of the Oversight contract: method, verb and path. */
function namedRecordRoutes(routesSource: string): Route[] {
  const out: Route[] = [];
  // One block per method: `  name: {` at two spaces, up to the next such line.
  const starts = [...routesSource.matchAll(/^ {2}([A-Za-z][A-Za-z0-9]*): \{$/gm)];
  starts.forEach((m, i) => {
    const from = m.index ?? 0;
    const to = starts[i + 1]?.index ?? routesSource.length;
    const block = routesSource.slice(from, to);
    const route = /\n {4}path: "([^"]+)"/.exec(block)?.[1];
    const verb = /\n {4}verb: "([A-Z]+)"/.exec(block)?.[1] ?? "";
    if (
      route &&
      /\n {4}stepUp: "named_record"/.test(block) &&
      /\n {4}service: "oversight"/.test(block)
    )
      out.push({ method: m[1] ?? "", verb, path: route });
  });
  return out;
}

/**
 * The source with every comment blanked (strings, template literals and regular characters kept),
 * so neither a guard nor a path inside a comment is seen. Positions are kept (comments become
 * spaces, line breaks stay).
 */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i] ?? "";
    const next = src[i + 1] ?? "";
    if (c === "/" && next === "/") {
      while (i < src.length && src[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (c === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      for (; i < stop; i++) out += src[i] === "\n" ? "\n" : " ";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      out += c;
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === "\\") {
          out += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        out += src[i];
        i++;
      }
      out += src[i] ?? "";
      i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * The source with every string and template literal's contents blanked (its quotes kept,
 * positions kept, line breaks kept), so a guard named only inside a string is not seen. A template
 * literal's `${…}` goes too: a guard there is not how an endpoint calls one, so it fails closed.
 */
function blankStrings(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i] ?? "";
    if (c === '"' || c === "'" || c === "`") {
      out += c;
      i++;
      while (i < src.length && src[i] !== c) {
        const step = src[i] === "\\" ? 2 : 1;
        for (let k = 0; k < step && i < src.length; k++, i++) out += src[i] === "\n" ? "\n" : " ";
      }
      out += src[i] ?? "";
      i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** The index just past the parenthesis closing the one at `open` (strings skipped), or the end. */
function closingParen(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return src.length;
}

/**
 * The index of the `(` that opens a call whose callee ends at `from` (whitespace and one balanced
 * `<…>` type-argument list skipped), or -1 when no call opens there. Inside the type arguments,
 * strings are skipped and `{…}`, `(…)` and `[…]` nest (an object type literal, a function type, a
 * tuple), so `api.streamOut<{ a: string; b: Array<number> }>(` is a call; a `;` or a closing
 * bracket outside any nesting ends the scan (a `<` that was a comparison, not type arguments).
 */
function callOpen(src: string, from: number): number {
  let i = from;
  const skipSpace = () => {
    while (i < src.length && /\s/.test(src[i] ?? "")) i++;
  };
  skipSpace();
  if (src[i] === "<") {
    let angle = 0;
    let nest = 0;
    let closed = false;
    for (; i < src.length && !closed; i++) {
      const c = src[i];
      if (c === '"' || c === "'" || c === "`") {
        i++;
        while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      } else if (c === "{" || c === "(" || c === "[") nest++;
      else if (c === "}" || c === ")" || c === "]") {
        if (nest === 0) return -1;
        nest--;
      } else if (c === ";" && nest === 0) return -1;
      else if (c === "<") angle++;
      else if (c === ">" && src[i - 1] !== "=") {
        angle--;
        closed = angle === 0 && nest === 0;
      }
    }
    if (!closed) return -1;
    skipSpace();
  }
  return src[i] === "(" ? i : -1;
}

/**
 * Every Encore endpoint declaration in comment-free source, whole: `api(…)` and every
 * `api.<kind>(…)` (`api.raw`, `api.streamIn`, `api.streamOut`, `api.streamInOut` …), with or
 * without type arguments. A call that names no `path:` is dropped later by `declaredPath`.
 */
function apiCalls(clean: string): string[] {
  return apiCallSpans(clean).map((c) => c.text);
}

/** `apiCalls`, each with the offset in `clean` where its call starts. */
function apiCallSpans(clean: string): { start: number; text: string }[] {
  const calls: { start: number; text: string }[] = [];
  for (const m of clean.matchAll(/(?<![\w$.])api(?:\s*\.\s*[A-Za-z_$][\w$]*)?/g)) {
    const start = m.index ?? 0;
    const open = callOpen(clean, start + m[0].length);
    if (open !== -1) calls.push({ start, text: clean.slice(start, closingParen(clean, open)) });
  }
  return calls;
}

/** The `path:` an endpoint declaration names, in any quote style, or null. */
function declaredPath(call: string): string | null {
  return /\bpath\s*:\s*(["'`])([^"'`$]+)\1/.exec(call)?.[2] ?? null;
}

/** The `method:` an endpoint declaration names (upper case), or null (any, as `"*"`). */
function declaredVerb(call: string): string | null {
  const v = /\bmethod\s*:\s*(["'`])([A-Za-z*]+)\1/.exec(call)?.[2]?.toUpperCase() ?? null;
  return v === "*" ? null : v;
}

/** A route's key: verb and path. */
const routeKey = (verb: string, p: string) => `${verb} ${p}`;

/**
 * A path's shape: every parameter segment (`:name`, `*name`, `!name`) reduced to one placeholder,
 * so `/requests/:id/view` and `/requests/:requestId/view` (the same URL to Encore) are one path.
 */
const pathShape = (p: string) =>
  p
    .split("/")
    .map((s) => (/^[:*!]/.test(s) ? ":" : s))
    .join("/");

/**
 * The named-record routes no endpoint declares (`missing`, `VERB path`) and the declarations that
 * don't call the guard inside their own `api(…)` (`unguarded`, `VERB path (file)`). A declaration
 * matches a route by path shape (parameter names ignored) and verb; one naming no verb (or `"*"`,
 * or a stream, which names none) matches every verb of the path, so it must be guarded. Another
 * verb on the same path (a list beside a named-record create) is not a named record and is left
 * alone. `declared` lists the contract's own keys of the routes some endpoint declares.
 */
function namedRecordGaps(
  routes: readonly Route[],
  files: readonly { file: string; source: string }[],
): { missing: string[]; unguarded: string[]; declared: string[] } {
  const wanted = new Set(routes.map((r) => routeKey(r.verb, r.path)));
  const found = new Set<string>();
  const unguarded: string[] = [];
  for (const f of files)
    for (const call of apiCalls(stripComments(f.source))) {
      const p = declaredPath(call);
      if (!p) continue;
      const verb = declaredVerb(call);
      const hits = routes
        .filter((r) => pathShape(r.path) === pathShape(p) && (verb === null || r.verb === verb))
        .map((r) => routeKey(r.verb, r.path));
      if (hits.length === 0) continue;
      for (const k of hits) found.add(k);
      if (!/\brequireFreshSsoStepUp\s*\(/.test(blankStrings(call)))
        unguarded.push(`${verb ? routeKey(verb, p) : routeKey("*", p)} (${f.file})`);
    }
  return {
    missing: [...wanted].filter((k) => !found.has(k)).sort(),
    unguarded,
    declared: [...found].sort(),
  };
}

/** A named-record route not built yet: the contract method it is, and why its case is skipped. */
interface Pending {
  method: string;
  reason: string;
}

/** The skip reason every pending route carries, with what it waits on. */
const notBuilt = (waitsOn: string) =>
  `ACA-2880: route not built yet (${waitsOn}); remove this skip in the change that adds the route`;

/**
 * The named-record routes ACA-2880 builds (`VERB path` → method and reason). Each one's case is
 * skipped while it is listed here; take a route out in the change that declares it.
 */
const ACA_2880_PENDING: Readonly<Record<string, Pending>> = {
  "POST /oversight/requests": {
    method: "createRequest",
    reason: notBuilt("the records-request lifecycle"),
  },
  "GET /oversight/requests/:requestId/view": {
    method: "getRequestView",
    reason: notBuilt("the academy-side share of a records request"),
  },
  "POST /oversight/requests/:requestId/openings": {
    method: "openRequestView",
    reason: notBuilt("the academy-side share and platform/files for an authority owner"),
  },
  "POST /oversight/evidence/:itemId/openings": {
    method: "openEvidenceDocument",
    reason: notBuilt("the evidence review queue and platform/files for an authority owner"),
  },
  "POST /oversight/academies/:academyId/documents/:documentId/open": {
    method: "openAcademyDocument",
    reason: notBuilt("the academy documents register and platform/files for an authority owner"),
  },
};

/**
 * The contract keys of the pending routes that some string or plain template literal in `files`
 * names by path shape (comments stripped first), whatever declares it: an `api(…)` call, an aliased
 * or namespace import of `api`, a const the declaration reads (r4c-22d f2, D2). It fails closed on
 * the path itself. The one literal left out is the own `path:` of an `api(…)` call `apiCallSpans`
 * sees that names another verb explicitly: that endpoint is another route on the same path (a
 * list beside a pending create). No verb, or `"*"`, or a stream, matches every verb.
 */
function pendingPathLiterals(
  pending: Readonly<Record<string, Pending>>,
  routes: readonly Route[],
  files: readonly { file: string; source: string }[],
): string[] {
  const waiting = routes.filter((r) => routeKey(r.verb, r.path) in pending);
  const found = new Set<string>();
  for (const f of files) {
    const clean = stripComments(f.source);
    // The offset of the opening quote of each seen call's own `path:`, with the verb it names.
    const ownVerb = new Map<number, string | null>();
    for (const c of apiCallSpans(clean)) {
      const own = /\bpath\s*:\s*["'`]/.exec(c.text);
      if (own) ownVerb.set(c.start + own.index + own[0].length - 1, declaredVerb(c.text));
    }
    for (const m of clean.matchAll(/(["'`])(\/[^"'`\s]*)(?=\1)/g)) {
      const shape = pathShape(m[2] ?? "");
      const verb = ownVerb.get(m.index ?? 0) ?? null;
      for (const r of waiting)
        if (pathShape(r.path) === shape && (verb === null || verb === r.verb))
          found.add(routeKey(r.verb, r.path));
    }
  }
  return [...found].sort();
}

/**
 * What the pending list gets wrong: a pending route some source declares (its skip must go in the
 * same change), and a pending entry that is no named-record route of the contract under the
 * method it names (a stale skip). `files` is every service source (any folder, `.ts` / `.tsx` /
 * `.mts`; `null` only when there is none, then only a stale entry is reported). A pending entry
 * must spell the contract's key exactly (that is the key its case is skipped by, and any other
 * spelling is refused as stale). A route counts as declared when a literal names its path shape
 * (`pendingPathLiterals`), so renamed parameters and forms the `api(…)` reader can't see count too.
 */
function pendingProblems(
  pending: Readonly<Record<string, Pending>>,
  routes: readonly Route[],
  files: readonly { file: string; source: string }[] | null,
): string[] {
  const named = new Map(routes.map((r) => [routeKey(r.verb, r.path), r.method]));
  const stale = Object.entries(pending)
    .filter(([key, p]) => named.get(key) !== p.method)
    .map(([key, p]) => `ACA-2880 pending ${key} is not the contract's named-record ${p.method}`);
  const declared = files === null ? [] : pendingPathLiterals(pending, routes, files);
  return [...stale, ...declared.map((key) => `ACA-2880 route ${key} is declared: remove its skip`)];
}

/** What the tripwire reports: nothing while the service is absent, else its gaps. */
function tripwireProblems(
  routes: readonly Route[],
  files: readonly { file: string; source: string }[] | null,
): string[] {
  if (files === null) return [];
  const { missing, unguarded } = namedRecordGaps(routes, files);
  return [
    ...missing.map((p) => `not declared: ${p}`),
    ...unguarded.map((p) => `no requireFreshSsoStepUp: ${p}`),
  ];
}

/** A `.ts` source the guard rule reads (not a test or declaration file). */
const isTsSource = (name: string) =>
  name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts");

/** A source the pending check reads: `.ts`, `.tsx` or `.mts`, not a test, spec or declaration. */
const isServiceSource = (name: string) =>
  /\.(?:ts|tsx|mts)$/.test(name) &&
  !/\.(?:test|spec)\.(?:ts|tsx|mts)$/.test(name) &&
  !/\.d\.(?:ts|mts)$/.test(name);

/** Every source file under `dir` that `keep` accepts (`node_modules` and `encore.gen` left out). */
function sourceFiles(dir: string, keep: (name: string) => boolean = isTsSource): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full, keep));
    else if (keep(name)) out.push(full);
  }
  return out;
}

describe("Oversight tripwire: named records call requireFreshSsoStepUp", () => {
  const routes = namedRecordRoutes(readFileSync(ROUTES, "utf8"));

  it("reads the named-record paths from the Oversight contract", () => {
    expect(routes.map((r) => r.method)).toEqual(
      expect.arrayContaining([
        "getRequestView",
        "openRequestView",
        "openEvidenceDocument",
        "openAcademyDocument",
      ]),
    );
    for (const r of routes) {
      expect(r.path.startsWith("/oversight/")).toBe(true);
      expect(["GET", "POST", "PUT", "PATCH", "DELETE"]).toContain(r.verb);
    }
  });

  const files = existsSync(SERVICE)
    ? sourceFiles(SERVICE).map((file) => ({
        file: path.relative(repo, file),
        source: readFileSync(file, "utf8"),
      }))
    : null;

  // One case per named-record route: declared and guarded. A route ACA-2880 has not built yet is
  // skipped (Vitest reports it as skipped) with its reason in the title; the case "a route pending
  // on ACA-2880 is not declared" below fails once that route is declared.
  const cases = routes.map((route) => {
    const key = routeKey(route.verb, route.path);
    const pending = ACA_2880_PENDING[key];
    return {
      route,
      skip: pending !== undefined,
      title: `${route.method} (${key}) is declared and calls requireFreshSsoStepUp${pending ? `: ${pending.reason}` : ""}`,
    };
  });
  for (const c of cases)
    it.skipIf(c.skip)(`${c.title}`, () => {
      expect(tripwireProblems([c.route], files)).toEqual([]);
    });

  it("every declared named-record endpoint calls requireFreshSsoStepUp, pending or not; every route not pending is declared", () => {
    const live = routes.filter((r) => !(routeKey(r.verb, r.path) in ACA_2880_PENDING));
    expect(tripwireProblems(live, files)).toEqual([]);
    expect(files === null ? [] : namedRecordGaps(routes, files).unguarded).toEqual([]);
  });

  // Every service source, any folder (Encore routes paths globally), `.tsx` and `.mts` too.
  const everywhere = sourceFiles(SERVICES, isServiceSource).map((file) => ({
    file: path.relative(repo, file),
    source: readFileSync(file, "utf8"),
  }));

  it("a route pending on ACA-2880 is not declared while its case is skipped, and every pending entry is a named-record route", () => {
    expect(pendingProblems(ACA_2880_PENDING, routes, everywhere)).toEqual([]);
  });

  it("the pending check reads every service folder, .tsx files too, and no tests", () => {
    const read = everywhere.map((f) => f.file);
    expect(read).toContain("services/lib/step-up.ts");
    expect(read.some((f) => f.endsWith(".tsx"))).toBe(true);
    expect(read.filter((f) => /\.(?:test|spec)\.|\.d\.m?ts$/.test(f))).toEqual([]);
  });
});

describe("the tripwire's detector (the verifier's variants, auth realm r3)", () => {
  const VIEW = "/oversight/requests/:requestId/view";
  const OPEN = "/oversight/requests/:requestId/openings";
  const R: Route[] = [
    { method: "getRequestView", verb: "GET", path: VIEW },
    { method: "openRequestView", verb: "POST", path: OPEN },
  ];
  /** The verb each fixture path is declared with (as the contract has it). */
  const verbOf = (p: string) => (p === OPEN ? "POST" : "GET");
  const guarded = (p: string, q = '"', verb = verbOf(p)) =>
    `export const e${p.length} = api({ expose: true, method: "${verb}", path: ${q}${p}${q} }, async (req) => {\n  requireFreshSsoStepUp(caller());\n  return view(req);\n});\n`;
  const bare = (p: string, q = '"', verb = verbOf(p)) =>
    `export const b${p.length}${verb} = api({ expose: true, method: "${verb}", path: ${q}${p}${q} }, async (req) => view(req));\n`;
  const one = (source: string) => [{ file: "services/oversight/views.ts", source }];
  const FILE = "(services/oversight/views.ts)";

  it("A: an unguarded named-record endpoint fails", () => {
    expect(tripwireProblems(R, one(bare(VIEW) + guarded(OPEN)))).toEqual([
      `no requireFreshSsoStepUp: GET ${VIEW} ${FILE}`,
    ]);
  });

  it("B: a guard only in a comment fails (line and block comments)", () => {
    const line = bare(VIEW).replace(
      "async (req) =>",
      "async (req) => // requireFreshSsoStepUp(a)\n",
    );
    const block = `/* requireFreshSsoStepUp(a) */\n${bare(VIEW)}`;
    for (const source of [line + guarded(OPEN), block + guarded(OPEN)])
      expect(tripwireProblems(R, one(source))).toEqual([
        `no requireFreshSsoStepUp: GET ${VIEW} ${FILE}`,
      ]);
  });

  it("C: a single-quoted unguarded path fails though another path is guarded", () => {
    expect(tripwireProblems(R, one(guarded(VIEW) + bare(OPEN, "'")))).toEqual([
      `no requireFreshSsoStepUp: POST ${OPEN} ${FILE}`,
    ]);
  });

  it("D: two endpoints in one file, only one guarded, fails", () => {
    expect(tripwireProblems(R, one(guarded(VIEW) + bare(OPEN, "`")))).toEqual([
      `no requireFreshSsoStepUp: POST ${OPEN} ${FILE}`,
    ]);
  });

  it("G: a guard named only inside a string or template literal fails", () => {
    for (const quoted of [
      `log("requireFreshSsoStepUp(caller())");`,
      "log('requireFreshSsoStepUp(caller())');",
      "log(`requireFreshSsoStepUp(caller())`);",
    ]) {
      const source = bare(VIEW).replace(
        "async (req) => view(req)",
        `async (req) => {\n  ${quoted}\n  return view(req);\n}`,
      );
      expect(tripwireProblems(R, one(source + guarded(OPEN)))).toEqual([
        `no requireFreshSsoStepUp: GET ${VIEW} ${FILE}`,
      ]);
    }
  });

  it("E: services/oversight absent passes", () => {
    expect(tripwireProblems(R, null)).toEqual([]);
  });

  it("every named-record route must be declared: one missing fails", () => {
    expect(tripwireProblems(R, one(guarded(VIEW)))).toEqual([`not declared: POST ${OPEN}`]);
    expect(tripwireProblems(R, one("export const nothing = 1;"))).toEqual([
      `not declared: GET ${VIEW}`,
      `not declared: POST ${OPEN}`,
    ]);
  });

  it("a path only in a comment is not a declaration", () => {
    expect(tripwireProblems(R, one(`// ${bare(VIEW)}${guarded(OPEN)}`))).toEqual([
      `not declared: GET ${VIEW}`,
    ]);
  });

  it("another verb on a named-record path is no named record; the named one still counts", () => {
    // An unguarded GET beside the named-record POST (a list beside a create) is left alone…
    expect(
      tripwireProblems(R, one(guarded(VIEW) + guarded(OPEN) + bare(OPEN, '"', "GET"))),
    ).toEqual([]);
    // …but it doesn't stand in for the POST: that one must still be declared and guarded.
    expect(tripwireProblems(R, one(guarded(VIEW) + guarded(OPEN, '"', "GET")))).toEqual([
      `not declared: POST ${OPEN}`,
    ]);
  });

  it('an endpoint declaring any verb ("*") on a named-record path must be guarded', () => {
    expect(tripwireProblems(R, one(guarded(VIEW) + bare(OPEN, '"', "*")))).toEqual([
      `no requireFreshSsoStepUp: * ${OPEN} ${FILE}`,
    ]);
  });

  it("every route declared and guarded, in either quote style or api.raw, passes", () => {
    const raw = guarded(OPEN, "'").replace("= api(", "= api.raw(");
    expect(tripwireProblems(R, one(guarded(VIEW) + raw))).toEqual([]);
    // Across files too.
    expect(
      tripwireProblems(R, [
        { file: "services/oversight/a.ts", source: guarded(VIEW) },
        { file: "services/oversight/b.ts", source: guarded(OPEN, "'") },
      ]),
    ).toEqual([]);
  });

  describe("the ACA-2880 pending list (CTO option A, r4c-22d)", () => {
    const P: Record<string, Pending> = {
      [`GET ${VIEW}`]: { method: "getRequestView", reason: "ACA-2880: route not built yet" },
    };

    it("a pending route nobody declares passes, and so does no service at all", () => {
      expect(pendingProblems(P, R, one(guarded(OPEN)))).toEqual([]);
      expect(pendingProblems(P, R, null)).toEqual([]);
    });

    it("a pending route that becomes declared fails, guarded or not: its skip must go", () => {
      for (const source of [guarded(VIEW), bare(VIEW), guarded(VIEW, "'") + guarded(OPEN)])
        expect(pendingProblems(P, R, one(source))).toEqual([
          `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
        ]);
      // Declared under any verb ("*") counts as declared too.
      expect(pendingProblems(P, R, one(bare(VIEW, '"', "*")))).toEqual([
        `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
      ]);
    });

    it("another verb on a pending path is not that route", () => {
      expect(pendingProblems(P, R, one(bare(VIEW, '"', "POST")))).toEqual([]);
    });

    it("a pending entry that is no named-record route of the contract, or names another method, fails", () => {
      const stale = { ...P, "POST /oversight/gone": { method: "gone", reason: "ACA-2880" } };
      expect(pendingProblems(stale, R, null)).toEqual([
        "ACA-2880 pending POST /oversight/gone is not the contract's named-record gone",
      ]);
      const renamed = { [`GET ${VIEW}`]: { method: "viewRequest", reason: "ACA-2880" } };
      expect(pendingProblems(renamed, R, null)).toEqual([
        `ACA-2880 pending GET ${VIEW} is not the contract's named-record viewRequest`,
      ]);
    });

    it("a declared pending route that is unguarded still fails the guard rule", () => {
      expect(namedRecordGaps(R, one(bare(VIEW))).unguarded).toEqual([`GET ${VIEW} ${FILE}`]);
    });

    // r4c-22d fix round 1 (D1): a pending route declared with other parameter names, or as a
    // stream, is the same URL to Encore, so it must trip both rules, never pass as "not declared".
    it("a pending route declared with renamed parameters is declared, and unguarded fails", () => {
      const viewRenamed = "/oversight/requests/:id/view";
      expect(pendingProblems(P, R, one(bare(viewRenamed)))).toEqual([
        `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
      ]);
      expect(tripwireProblems(R, one(bare(viewRenamed) + guarded(OPEN)))).toEqual([
        `no requireFreshSsoStepUp: GET ${viewRenamed} ${FILE}`,
      ]);
      // Two renamed parameters on the academy document route.
      const doc = "/oversight/academies/:academyId/documents/:documentId/open";
      const docRenamed = "/oversight/academies/:aid/documents/:did/open";
      const routes: Route[] = [{ method: "openAcademyDocument", verb: "POST", path: doc }];
      const pending = { [`POST ${doc}`]: { method: "openAcademyDocument", reason: "ACA-2880" } };
      const source = one(bare(docRenamed, '"', "POST"));
      expect(pendingProblems(pending, routes, source)).toEqual([
        `ACA-2880 route POST ${doc} is declared: remove its skip`,
      ]);
      expect(tripwireProblems(routes, source)).toEqual([
        `no requireFreshSsoStepUp: POST ${docRenamed} ${FILE}`,
      ]);
      // Guarded under renamed parameters, a route that is not pending counts as declared.
      expect(tripwireProblems(R, one(guarded(viewRenamed) + guarded(OPEN)))).toEqual([]);
    });

    it("a pending route declared as a stream (streamOut, streamIn, streamInOut) is declared, and unguarded fails", () => {
      /** A streaming endpoint (no method: a stream answers every verb of its path). */
      const stream = (p: string, kind: string, typeArgs: string, guard: boolean) =>
        `export const s${kind} = api.${kind}${typeArgs}({ expose: true, path: "${p}" }, async (stream) => {\n${guard ? "  requireFreshSsoStepUp(caller());\n" : ""}  await stream.send(view());\n});\n`;
      for (const kind of ["streamOut", "streamIn", "streamInOut"])
        for (const typeArgs of [
          "",
          "<Frame>",
          "<Handshake, Promise<Frame>>",
          "<{ a: string }>",
          "<{ a: string; b: Array<number> }, [Frame, (x: number) => void]>",
          '<"a>" | "b", Frame>',
        ]) {
          expect(pendingProblems(P, R, one(stream(VIEW, kind, typeArgs, false)))).toEqual([
            `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
          ]);
          expect(
            tripwireProblems(R, one(stream(VIEW, kind, typeArgs, false) + guarded(OPEN))),
          ).toEqual([`no requireFreshSsoStepUp: * ${VIEW} ${FILE}`]);
          expect(
            tripwireProblems(R, one(stream(VIEW, kind, typeArgs, true) + guarded(OPEN))),
          ).toEqual([]);
        }
      // The verifier's exact variants: streamOut with an object type argument, and streamOut under
      // a renamed parameter, each trip both rules.
      const objectTyped = stream(VIEW, "streamOut", "<{ a: string }>", false);
      expect(pendingProblems(P, R, one(objectTyped))).toEqual([
        `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
      ]);
      expect(tripwireProblems(R, one(objectTyped + guarded(OPEN)))).toEqual([
        `no requireFreshSsoStepUp: * ${VIEW} ${FILE}`,
      ]);
      const renamed = stream("/oversight/requests/:requestId2/view", "streamOut", "", false);
      expect(pendingProblems(P, R, one(renamed))).toEqual([
        `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
      ]);
      expect(tripwireProblems(R, one(renamed + guarded(OPEN)))).toEqual([
        `no requireFreshSsoStepUp: * /oversight/requests/:requestId2/view ${FILE}`,
      ]);
    });

    it("a declaration with type arguments, api<Req, Resp>(…), is a declaration", () => {
      for (const typeArgs of [
        "<ViewParams, Promise<View>>",
        "<{ id: string }, { view: View[] }>",
      ]) {
        const typed = bare(VIEW).replace("= api(", `= api${typeArgs}(`);
        expect(pendingProblems(P, R, one(typed))).toEqual([
          `ACA-2880 route GET ${VIEW} is declared: remove its skip`,
        ]);
        expect(tripwireProblems(R, one(typed + guarded(OPEN)))).toEqual([
          `no requireFreshSsoStepUp: GET ${VIEW} ${FILE}`,
        ]);
      }
    });

    it("an `api` that opens no call (an import, a comparison) is no declaration", () => {
      expect(apiCalls('import { api } from "encore.dev/api";\nconst x = api < 3;\n')).toEqual([]);
      expect(apiCalls("const y = api.streamOut < limit; f(1);\n")).toEqual([]);
    });

    it("reduces every :name, *name and !name segment to one placeholder, and nothing else", () => {
      expect(pathShape("/a/:x/b/*rest")).toBe(pathShape("/a/:y/b/!fallback"));
      expect(pathShape("/oversight/requests/:id/view")).toBe("/oversight/requests/:/view");
      expect(pathShape("/oversight/requests/:id/view")).not.toBe(
        pathShape("/oversight/requests/:id/openings"),
      );
    });

    // r4c-22d fix round 2 (D2): "declared" fails closed on the path itself, whatever declares it.
    describe("a pending path declared in a form the api(…) reader can't see still counts", () => {
      const DECLARED = [`ACA-2880 route GET ${VIEW} is declared: remove its skip`];
      const handler = "async () => view())";

      // The real suite hands pendingProblems every service folder ("the pending check reads every
      // service folder" above fails if it is cut back to services/oversight).
      it("in another service folder (Encore routes paths globally)", () => {
        const probe = `export const v = api({ expose: true, method: "GET", path: "${VIEW}" }, ${handler};\n`;
        expect(
          pendingProblems(P, R, [{ file: "services/platform/zzprobe/zzprobe.ts", source: probe }]),
        ).toEqual(DECLARED);
      });

      it("through an aliased import of api", () => {
        const probe = `import { api as endpoint } from "encore.dev/api";\nexport const v = endpoint({ expose: true, method: "GET", path: "${VIEW}" }, ${handler};\n`;
        expect(pendingProblems(P, R, one(probe))).toEqual(DECLARED);
      });

      it("through a namespace import of encore.dev/api", () => {
        const probe = `import * as encore from "encore.dev/api";\nexport const v = encore.api({ expose: true, method: "GET", path: '${VIEW}' }, ${handler};\n`;
        expect(pendingProblems(P, R, one(probe))).toEqual(DECLARED);
      });

      it("through a const path, under any parameter name and in a plain template literal", () => {
        for (const literal of [`"${VIEW}"`, "`/oversight/requests/:id/view`"]) {
          const probe = `const VIEW = ${literal};\nexport const v = api({ expose: true, method: "GET", path: VIEW }, ${handler};\n`;
          expect(pendingProblems(P, R, one(probe))).toEqual(DECLARED);
        }
      });

      it("in a .tsx or .mts file: the pending check reads those, and no test, spec or declaration", () => {
        for (const name of ["views.ts", "views.tsx", "views.mts"])
          expect(isServiceSource(name)).toBe(true);
        for (const name of ["a.test.ts", "a.test.tsx", "a.spec.ts", "a.d.ts", "a.d.mts", "a.js"])
          expect(isServiceSource(name)).toBe(false);
      });

      it("another verb leaves out only the call's own path, never a pending path elsewhere in it", () => {
        const own = `export const p = api({ expose: true, method: "POST", path: "${VIEW}" }, ${handler};\n`;
        expect(pendingProblems(P, R, one(own))).toEqual([]);
        const inside = `export const p = api({ expose: true, method: "POST", path: "/oversight/other" }, async () => go("${VIEW}"));\n`;
        expect(pendingProblems(P, R, one(inside))).toEqual(DECLARED);
      });

      it("a quoted pending path only in a comment, or under another shape, is not a declaration", () => {
        const commented = `// endpoint({ method: "GET", path: "${VIEW}" })\n/* "${VIEW}" */\nexport const x = 1;\n`;
        expect(pendingProblems(P, R, one(commented))).toEqual([]);
        expect(
          pendingProblems(P, R, one(`const u = "/oversight/requests/:id/view/more";\n`)),
        ).toEqual([]);
      });
    });

    it("every real pending entry names ACA-2880 and says when its skip goes", () => {
      expect(Object.keys(ACA_2880_PENDING)).toHaveLength(5);
      for (const p of Object.values(ACA_2880_PENDING)) {
        expect(p.reason.startsWith("ACA-2880: route not built yet")).toBe(true);
        expect(p.reason).toContain("remove this skip in the change that adds the route");
      }
    });
  });

  it("blanks strings, keeping their quotes, positions and line breaks", () => {
    expect(blankStrings(`a("x(y)") + 'z' + \`q\nr\``)).toBe(`a("    ") + ' ' + \` \n \``);
    expect(blankStrings('f("a\\"b")')).toBe('f("    ")');
  });

  it("strips comments without touching strings that look like them", () => {
    expect(stripComments('const u = "http://x"; // gone')).toBe('const u = "http://x";        ');
    const call = apiCalls(stripComments(guarded(OPEN)))[0] ?? "";
    expect(declaredPath(call)).toBe(OPEN);
    expect(declaredVerb(call)).toBe("POST");
  });
});
