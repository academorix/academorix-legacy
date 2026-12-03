/**
 * The hand-written hooks registry against the code, both ways (ACA-183): every top-level declaration
 * in a `src/react` file that calls TanStack's query or mutation hooks itself is listed in
 * `hand-written-hooks.registry.ts`, and every entry there names such a site (or, for `via:
 * "runtime"`, a declaration over the runtime helpers). The scan reads the TypeScript syntax tree, so
 * a comment or a string that mentions `useQuery` is not a site.
 */
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  HAND_WRITTEN_HOOK_GROUPS,
  HAND_WRITTEN_HOOKS,
  TARGET_SCOPE_NOTE,
  type HandWrittenHook,
  type HandWrittenHookGroup,
} from "../hand-written-hooks.registry";

/** TanStack hooks whose direct call makes a hand-written site. */
const TANSTACK = new Set([
  "useQuery",
  "useMutation",
  "useInfiniteQuery",
  "useQueries",
  "useSuspenseQuery",
  "useSuspenseInfiniteQuery",
  "useSuspenseQueries",
]);

/** The runtime helpers a `via: "runtime"` entry calls over a spec of its own. */
const RUNTIME = new Set([
  "useEndpointQuery",
  "useEndpointInfiniteQuery",
  "useEndpointMutation",
  "useIdempotentWrite",
  "usePageWrite",
]);

/** One top-level declaration and what it calls directly (nested functions count as its own). */
interface Site {
  file: string;
  hook: string;
  tanstack: boolean;
  runtime: boolean;
}

/** The top-level declarations of one file that call a TanStack hook or a runtime helper. */
function sitesIn(file: string, source: string): Site[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const declarations: { name: string; node: ts.Node }[] = [];
  for (const statement of tree.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
      declarations.push({ name: statement.name.text, node: statement.body });
    else if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer)
          declarations.push({ name: d.name.text, node: d.initializer });
  }
  const sites = new Map<string, Site>();
  for (const { name, node } of declarations) {
    const found: Site = { file, hook: name, tanstack: false, runtime: false };
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        if (TANSTACK.has(n.expression.text)) found.tanstack = true;
        if (RUNTIME.has(n.expression.text)) found.runtime = true;
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    if (found.tanstack || found.runtime) {
      const seen = sites.get(name);
      sites.set(
        name,
        seen
          ? {
              ...seen,
              tanstack: seen.tanstack || found.tanstack,
              runtime: seen.runtime || found.runtime,
            }
          : found,
      );
    }
  }
  return [...sites.values()];
}

type Entry = Pick<HandWrittenHook, "file" | "hook" | "via">;

const keyOf = (s: { file: string; hook: string }) => `${s.file}#${s.hook}`;

/**
 * The two ways the registry can drift: a TanStack site with no entry (`unregistered`), and an entry
 * with no site of its kind (`orphaned`: gone, renamed, or a runtime entry that calls TanStack).
 */
function compare(sites: readonly Site[], entries: readonly Entry[]) {
  const byKey = new Map(sites.map((s) => [keyOf(s), s]));
  const listed = new Set(entries.filter((e) => e.via === undefined).map(keyOf));
  const unregistered = sites.filter((s) => s.tanstack && !listed.has(keyOf(s))).map(keyOf);
  const orphaned = entries
    .filter((e) => {
      const s = byKey.get(keyOf(e));
      return !s || (e.via === "runtime" ? !s.runtime : !s.tanstack);
    })
    .map(keyOf);
  return { unregistered, orphaned };
}

const dir = new URL("../", import.meta.url);
const sourceFiles = readdirSync(dir)
  .filter((name) => /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name))
  .sort();
const sites = sourceFiles.flatMap((name) =>
  sitesIn(name, readFileSync(new URL(name, dir), "utf8")),
);

describe("hand-written hooks registry", () => {
  it("lists every hand-written TanStack site in src/react", () => {
    expect(compare(sites, HAND_WRITTEN_HOOKS).unregistered).toEqual([]);
  });

  it("names a real site in every entry", () => {
    expect(compare(sites, HAND_WRITTEN_HOOKS).orphaned).toEqual([]);
  });

  it("holds each site once, in a file that exists", () => {
    const keys = HAND_WRITTEN_HOOKS.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of HAND_WRITTEN_HOOKS) expect(sourceFiles).toContain(e.file);
  });

  it("gives every entry a known group and a one-line reason", () => {
    for (const e of HAND_WRITTEN_HOOKS) {
      expect(Object.keys(HAND_WRITTEN_HOOK_GROUPS)).toContain(e.group);
      expect(e.reason.trim()).not.toBe("");
      expect(e.reason).not.toMatch(/\n/);
    }
  });

  it("marks G1, G3, G5 and the runtime helpers permanent; G1 carries the target-scope note", () => {
    const permanent: readonly HandWrittenHookGroup[] = ["G1", "G3", "G5", "runtime"];
    for (const group of permanent)
      expect(HAND_WRITTEN_HOOK_GROUPS[group].status).toBe("permanent exception");
    const g1 = HAND_WRITTEN_HOOKS.filter((e) => e.group === "G1");
    expect(g1.length).toBeGreaterThan(0);
    expect(g1.filter((e) => e.note !== TARGET_SCOPE_NOTE).map(keyOf)).toEqual([]);
    const noted = HAND_WRITTEN_HOOKS.filter((e) => e.group !== "G1" && e.note !== undefined);
    expect(noted.map(keyOf)).toEqual([]);
    expect(TARGET_SCOPE_NOTE).toBe(
      "target parameter for a staff screen (grants, audit, settings), not the caller's own tenant or scope; rule 10 holds",
    );
  });

  it("marks G2, G4, G6 and G7 pending a Window C generator option, each with its issue", () => {
    const issues: Readonly<Record<string, string>> = {
      G2: "STA-2942",
      G4: "STA-2943",
      G6: "STA-2944",
      G7: "ACA-4007",
    };
    for (const [group, issue] of Object.entries(issues)) {
      const entries = HAND_WRITTEN_HOOKS.filter((e) => e.group === group);
      expect(entries.length).toBeGreaterThan(0);
      for (const e of entries) {
        expect(e.status).toBe("pending generator option (Window C)");
        expect(e.issue).toBe(issue);
      }
    }
    const permanent = HAND_WRITTEN_HOOKS.filter((e) => !(e.group in issues));
    expect(
      permanent
        .filter((e) => e.status !== "permanent exception" || e.issue !== undefined)
        .map(keyOf),
    ).toEqual([]);
  });
});

describe("the registry check itself", () => {
  const sample = [
    'import { useMutation, useQuery } from "@tanstack/react-query";',
    "// useQuery in a comment is not a site",
    'const label = "useMutation";',
    "export const useListed = () => useQuery({ queryKey: [1], queryFn: () => 1 });",
    "export function useUnlisted() {",
    "  const inner = () => useMutation<number, Error, void>({ mutationFn: async () => 1 });",
    "  return inner();",
    "}",
    "export const useOverRuntime = () => useEndpointQuery(spec, {}, (api) => api.x());",
    "export const useComposed = () => useListed();",
  ].join("\n");
  const found = sitesIn("fake.tsx", sample);

  it("finds direct and nested calls by their top-level declaration, and nothing else", () => {
    expect(found.map(keyOf).sort()).toEqual([
      "fake.tsx#useListed",
      "fake.tsx#useOverRuntime",
      "fake.tsx#useUnlisted",
    ]);
  });

  it("fails a hand-written site that is not in the registry", () => {
    const entries: Entry[] = [
      { file: "fake.tsx", hook: "useListed" },
      { file: "fake.tsx", hook: "useOverRuntime", via: "runtime" },
    ];
    expect(compare(found, entries)).toEqual({
      unregistered: ["fake.tsx#useUnlisted"],
      orphaned: [],
    });
  });

  it("fails an entry with no matching site", () => {
    const entries: Entry[] = [
      { file: "fake.tsx", hook: "useListed" },
      { file: "fake.tsx", hook: "useUnlisted" },
      { file: "fake.tsx", hook: "useGone" },
      { file: "other.tsx", hook: "useListed" },
    ];
    expect(compare(found, entries).orphaned).toEqual(["fake.tsx#useGone", "other.tsx#useListed"]);
  });

  it("fails an entry whose kind does not match its site", () => {
    const entries: Entry[] = [
      { file: "fake.tsx", hook: "useListed", via: "runtime" },
      { file: "fake.tsx", hook: "useUnlisted" },
      { file: "fake.tsx", hook: "useOverRuntime" },
    ];
    expect(compare(found, entries)).toEqual({
      unregistered: ["fake.tsx#useListed"],
      orphaned: ["fake.tsx#useListed", "fake.tsx#useOverRuntime"],
    });
  });
});
