import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { isModulePrefix } from "../functions/module-prefix.function";

/*
 * Settings reads with a two-segment prefix (`notifications.weeklyDigest.`, `billing.addOns.`)
 * failed on every call: `tenantValuesInternal` takes a module prefix only (./module-prefix.ts).
 * Pure guard over every non-test file in services/: each prefix that reaches a settings read is
 * traced and held to that one rule, so a third two-segment prefix fails CI instead of production.
 *
 * Traced: a literal; a constant, local or imported; an item of a list that is mapped or looped
 * over (commerce's `TENANT_PREFIXES`); an argument of a named helper that passes it on (the
 * `prefixes` of `unsavedLegacyRows` in platform/service-kit/legacy-settings.ts), followed to every caller; a call
 * of a `ReadTenantValues` parameter or of a local wrapper around the settings read. A wrapper
 * that forwards the whole request may only be handed to a `ReadTenantValues` parameter. Anything
 * the scan cannot trace is a failure too, never a silent pass.
 */

const READERS = new Set(["tenantValuesInternal", "platformValuesInternal"]);
const READ_TYPE = "ReadTenantValues";
const ITERATORS = new Set(["map", "flatMap", "forEach"]);

interface Site {
  file: string;
  line: number;
  prefix: string;
}
interface Gap {
  file: string;
  line: number;
  why: string;
}
interface Delegation {
  fn: string;
  index: number;
  list: boolean;
}
type Resolved = { values: string[] } | { delegate: Delegation } | { gap: string };
type Binding =
  | { kind: "param"; fn: ts.SignatureDeclaration; index: number; param: ts.ParameterDeclaration }
  | { kind: "forOf"; loop: ts.ForOfStatement }
  | { kind: "const"; init: ts.Expression; sf: ts.SourceFile }
  | { kind: "missing" };

const visit = (node: ts.Node, fn: (n: ts.Node) => void): void => {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
};

const unwrap = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e)
    ? unwrap(e.expression)
    : e;

const calleeName = (call: ts.CallExpression): string | undefined =>
  ts.isIdentifier(call.expression)
    ? call.expression.text
    : ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name.text
      : undefined;

const isReadType = (t: ts.TypeNode | undefined): boolean =>
  t !== undefined &&
  ts.isTypeReferenceNode(t) &&
  ts.isIdentifier(t.typeName) &&
  t.typeName.text === READ_TYPE;

function fnName(fn: ts.SignatureDeclaration): string | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name)
    return ts.isIdentifier(fn.name) ? fn.name.text : undefined;
  if (
    (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
    ts.isVariableDeclaration(fn.parent) &&
    ts.isIdentifier(fn.parent.name)
  )
    return fn.parent.name.text;
  return undefined;
}

/** Every prefix that reaches a settings read in `files`, and every read the scan cannot trace. */
function scanSettingsPrefixes(
  files: readonly string[],
  load: (file: string) => string | undefined,
): { sites: Site[]; gaps: Gap[] } {
  const parsed = new Map<string, ts.SourceFile | null>();
  const parse = (file: string): ts.SourceFile | undefined => {
    const hit = parsed.get(file);
    if (hit !== undefined) return hit ?? undefined;
    const text = load(file);
    const sf =
      text === undefined
        ? null
        : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    parsed.set(file, sf);
    return sf ?? undefined;
  };
  const sites: Site[] = [];
  const gaps: Gap[] = [];
  const queue: Delegation[] = [];
  const where = (sf: ts.SourceFile, node: ts.Node) => ({
    file: sf.fileName,
    line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
  });

  const importTarget = (from: string, spec: string): string | undefined => {
    if (!spec.startsWith(".")) return undefined;
    const base = resolve(dirname(from), spec.replace(/\.js$/, ".ts"));
    return [base, `${base}.ts`, join(base, "index.ts")].find(
      (f) => f.endsWith(".ts") && load(f) !== undefined,
    );
  };

  const topLevelConst = (sf: ts.SourceFile, name: string): ts.Expression | undefined => {
    for (const st of sf.statements)
      if (ts.isVariableStatement(st))
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer)
            return d.initializer;
    return undefined;
  };

  const bind = (name: string, from: ts.Node, sf: ts.SourceFile): Binding => {
    for (let n: ts.Node | undefined = from.parent; n; n = n.parent) {
      if (ts.isFunctionLike(n)) {
        const index = n.parameters.findIndex(
          (p) => ts.isIdentifier(p.name) && p.name.text === name,
        );
        const param = n.parameters[index];
        if (param) return { kind: "param", fn: n, index, param };
      }
      if (
        ts.isForOfStatement(n) &&
        ts.isVariableDeclarationList(n.initializer) &&
        n.initializer.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)
      )
        return { kind: "forOf", loop: n };
      if (ts.isBlock(n) || ts.isSourceFile(n))
        for (const st of n.statements) {
          if (ts.isVariableStatement(st))
            for (const d of st.declarationList.declarations)
              if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer)
                return { kind: "const", init: d.initializer, sf };
          const named =
            ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)
              ? st.importClause?.namedBindings
              : undefined;
          if (named && ts.isNamedImports(named) && ts.isImportDeclaration(st))
            for (const el of named.elements)
              if (el.name.text === name) {
                const spec = st.moduleSpecifier;
                const target = ts.isStringLiteral(spec)
                  ? importTarget(sf.fileName, spec.text)
                  : undefined;
                const tsf = target === undefined ? undefined : parse(target);
                const init = tsf
                  ? topLevelConst(tsf, (el.propertyName ?? el.name).text)
                  : undefined;
                return init && tsf ? { kind: "const", init, sf: tsf } : { kind: "missing" };
              }
        }
    }
    return { kind: "missing" };
  };

  /** The list a callback parameter walks: `LIST.map((prefix) => …)`. */
  const iterated = (fn: ts.SignatureDeclaration, index: number): ts.Expression | undefined => {
    const call = fn.parent;
    if (index !== 0 || !ts.isCallExpression(call) || !call.arguments.some((a) => a === fn))
      return undefined;
    const callee = call.expression;
    return ts.isPropertyAccessExpression(callee) && ITERATORS.has(callee.name.text)
      ? callee.expression
      : undefined;
  };

  const fromBinding = (name: string, from: ts.Node, sf: ts.SourceFile, list: boolean): Resolved => {
    const b = bind(name, from, sf);
    if (b.kind === "const") return list ? listOf(b.init, b.sf) : scalarOf(b.init, b.sf);
    if (b.kind === "forOf")
      return list ? { gap: `${name} is one item of a list` } : listOf(b.loop.expression, sf);
    if (b.kind === "param") {
      const source = iterated(b.fn, b.index);
      if (source) return list ? { gap: `${name} is one item of a list` } : listOf(source, sf);
      const fn = fnName(b.fn);
      return fn
        ? { delegate: { fn, index: b.index, list } }
        : { gap: `${name} is a parameter of an unnamed function` };
    }
    return { gap: `${name} cannot be traced` };
  };

  const scalarOf = (expr: ts.Expression, sf: ts.SourceFile): Resolved => {
    const e = unwrap(expr);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { values: [e.text] };
    if (ts.isIdentifier(e)) return fromBinding(e.text, e, sf, false);
    return { gap: `the prefix \`${e.getText(sf)}\` cannot be traced` };
  };

  const listOf = (expr: ts.Expression, sf: ts.SourceFile): Resolved => {
    const e = unwrap(expr);
    if (ts.isIdentifier(e)) return fromBinding(e.text, e, sf, true);
    if (!ts.isArrayLiteralExpression(e))
      return { gap: `the prefix list \`${e.getText(sf)}\` cannot be traced` };
    const values: string[] = [];
    for (const el of e.elements) {
      const r = ts.isSpreadElement(el) ? listOf(el.expression, sf) : scalarOf(el, sf);
      if ("gap" in r) return r;
      if ("delegate" in r) return { gap: `an item of \`${e.getText(sf)}\` is a parameter` };
      values.push(...r.values);
    }
    return { values };
  };

  const record = (r: Resolved, sf: ts.SourceFile, node: ts.Node) => {
    if ("values" in r) for (const prefix of r.values) sites.push({ ...where(sf, node), prefix });
    else if ("delegate" in r) queue.push(r.delegate);
    else gaps.push({ ...where(sf, node), why: r.gap });
  };

  // Functions with a `ReadTenantValues` parameter: the only places a forwarding wrapper may go.
  const readTyped = new Map<string, Set<number>>();
  const candidates = files.filter((f) => {
    const text = load(f);
    return text !== undefined && (text.includes("ValuesInternal") || text.includes(READ_TYPE));
  });
  for (const file of candidates) {
    const sf = parse(file);
    if (sf)
      visit(sf, (n) => {
        if (!ts.isFunctionLike(n)) return;
        const name = fnName(n);
        n.parameters.forEach((p, i) => {
          if (name && isReadType(p.type))
            readTyped.set(name, (readTyped.get(name) ?? new Set<number>()).add(i));
        });
      });
  }
  const okArg = (call: ts.CallExpression, index: number): boolean => {
    const name = calleeName(call);
    return name !== undefined && (readTyped.get(name)?.has(index) ?? false);
  };

  /**
   * Whether `fn` forwards a request it was handed to a reader. A wrapper that builds its own request
   * (`(tenantId) => () => settings.tenantValuesInternal({ tenantId, prefix: "tenancy." })`) is not a
   * forwarder: its prefix is read at the inner call, so its callers are not reads of their own.
   */
  const forwards = (fn: ts.Node): boolean => {
    let found = false;
    visit(fn, (n) => {
      if (!ts.isCallExpression(n) || !READERS.has(calleeName(n) ?? "")) return;
      const arg = n.arguments[0];
      if (!(arg && ts.isObjectLiteralExpression(arg))) found = true;
    });
    return found;
  };

  const isReaderCall = (call: ts.CallExpression, sf: ts.SourceFile): boolean => {
    const e = call.expression;
    if (ts.isPropertyAccessExpression(e)) return READERS.has(e.name.text);
    if (!ts.isIdentifier(e)) return false;
    if (READERS.has(e.text)) return true;
    const b = bind(e.text, e, sf);
    if (b.kind === "param") return isReadType(b.param.type);
    if (b.kind !== "const") return false;
    const init = unwrap(b.init);
    return (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) && forwards(init);
  };

  /** `(req) => settings.tenantValuesInternal(req)`: only ever handed to a `ReadTenantValues`. */
  const checkForwarder = (fn: ts.ArrowFunction, sf: ts.SourceFile) => {
    const parent = fn.parent;
    if (ts.isCallExpression(parent)) {
      if (!okArg(parent, parent.arguments.indexOf(fn)))
        gaps.push({
          ...where(sf, fn),
          why: "a settings read wrapper handed to an untraced function",
        });
      return;
    }
    if (!ts.isVariableDeclaration(parent) || !ts.isIdentifier(parent.name)) {
      gaps.push({ ...where(sf, fn), why: "a settings read wrapper that cannot be traced" });
      return;
    }
    const name = parent.name;
    const scope = ts.findAncestor(parent, (n) => ts.isBlock(n) || ts.isSourceFile(n)) ?? sf;
    visit(scope, (n) => {
      if (!ts.isIdentifier(n) || n.text !== name.text || n === name) return;
      const p = n.parent;
      if ((ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p)) && p.name === n) return;
      if (ts.isCallExpression(p) && (p.expression === n || okArg(p, p.arguments.indexOf(n))))
        return;
      gaps.push({ ...where(sf, n), why: `the settings read wrapper ${name.text} goes untraced` });
    });
  };

  const onRead = (call: ts.CallExpression, sf: ts.SourceFile) => {
    const arg = call.arguments[0];
    if (arg && ts.isObjectLiteralExpression(arg)) {
      const prop = arg.properties.find(
        (p) =>
          (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
          ts.isIdentifier(p.name) &&
          p.name.text === "prefix",
      );
      const r: Resolved =
        prop && ts.isPropertyAssignment(prop)
          ? scalarOf(prop.initializer, sf)
          : prop && ts.isShorthandPropertyAssignment(prop)
            ? fromBinding("prefix", prop, sf, false)
            : { gap: "a settings read without a traceable prefix" };
      record(r, sf, call);
      return;
    }
    if (arg && ts.isIdentifier(arg)) {
      const b = bind(arg.text, arg, sf);
      if (b.kind === "param" && ts.isArrowFunction(b.fn) && b.fn.body === call) {
        checkForwarder(b.fn, sf);
        return;
      }
    }
    gaps.push({ ...where(sf, call), why: "a settings read whose request cannot be traced" });
  };

  for (const file of candidates) {
    const sf = parse(file);
    if (sf)
      visit(sf, (n) => {
        if (ts.isCallExpression(n) && isReaderCall(n, sf)) onRead(n, sf);
      });
  }

  // A prefix passed on through a named helper: follow it to every caller of the helper.
  const seen = new Set<string>();
  for (let d = queue.shift(); d; d = queue.shift()) {
    const job = d;
    const key = `${job.fn}#${job.index}#${job.list}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const file of files) {
      if (!load(file)?.includes(job.fn)) continue;
      const sf = parse(file);
      if (sf)
        visit(sf, (n) => {
          if (!ts.isCallExpression(n) || calleeName(n) !== job.fn) return;
          const arg = n.arguments[job.index];
          const r: Resolved =
            arg === undefined
              ? { gap: `${job.fn} called without argument ${job.index + 1}` }
              : job.list
                ? listOf(arg, sf)
                : scalarOf(arg, sf);
          record(r, sf, n);
        });
    }
  }
  return { sites, gaps };
}

const problems = (scan: { sites: Site[]; gaps: Gap[] }, root = "/"): string[] => [
  ...scan.sites
    .filter((s) => !isModulePrefix(s.prefix))
    .map(
      (s) =>
        `${relative(root, s.file)}:${s.line} reads settings with "${s.prefix}", not a module prefix`,
    ),
  ...scan.gaps.map((g) => `${relative(root, g.file)}:${g.line} ${g.why}`),
];

const SERVICES = resolve(__dirname, "../../../../../..");
const SKIP_DIRS = new Set(["node_modules", "encore.gen", "dist"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory())
      return SKIP_DIRS.has(e.name) || e.name.startsWith(".") ? [] : sourceFiles(path);
    return e.isFile() &&
      e.name.endsWith(".ts") &&
      !e.name.endsWith(".test.ts") &&
      !e.name.endsWith(".d.ts")
      ? [path]
      : [];
  });
}

const diskCache = new Map<string, string | null>();
const fromDisk = (file: string): string | undefined => {
  const hit = diskCache.get(file);
  if (hit !== undefined) return hit ?? undefined;
  let text: string | null = null;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    text = null;
  }
  diskCache.set(file, text);
  return text ?? undefined;
};

const ENCORE = 'import { settings } from "~encore/clients";';
const PLANTED: Record<string, string> = {
  "/v/direct.ts": [
    ENCORE,
    "export const a = (tenantId: string) =>",
    '  settings.tenantValuesInternal({ tenantId, prefix: "notifications.weeklyDigest." });',
  ].join("\n"),
  "/v/constant.ts": [
    ENCORE,
    'const PREFIX = "safety.firstChunk.";',
    "export const b = (tenantId: string) => settings.tenantValuesInternal({ tenantId, prefix: PREFIX });",
  ].join("\n"),
  "/v/prefixes.ts": 'export const PREFIXES = ["billing.", "billing.addOns."] as const;',
  "/v/listed.ts": [
    ENCORE,
    'import { PREFIXES } from "./prefixes";',
    "export const c = (tenantId: string) =>",
    "  Promise.all(PREFIXES.map((prefix) => settings.tenantValuesInternal({ tenantId, prefix })));",
  ].join("\n"),
  "/v/helper.ts": [
    'import type { ReadTenantValues } from "./legacy";',
    "export async function readAll(read: ReadTenantValues, tenantId: string, prefixes: readonly string[]) {",
    "  for (const prefix of prefixes) await read({ tenantId, prefix });",
    "}",
  ].join("\n"),
  "/v/helped.ts": [
    ENCORE,
    'import { readAll } from "./helper";',
    "export const d = (tenantId: string) =>",
    '  readAll((req) => settings.tenantValuesInternal(req), tenantId, ["frontDesk.latePickup."]);',
  ].join("\n"),
  "/v/untraced.ts": [
    ENCORE,
    "export const e = (tenantId: string, pick: () => string) =>",
    "  settings.tenantValuesInternal({ tenantId, prefix: pick() });",
  ].join("\n"),
};

describe("settings prefixes across services/", () => {
  it("are all module prefixes the settings service accepts, every one traced", () => {
    const scan = scanSettingsPrefixes(sourceFiles(SERVICES), fromDisk);
    expect(problems(scan, SERVICES)).toEqual([]);
    const found = scan.sites.map((s) => `${relative(SERVICES, s.file)} ${s.prefix}`);
    // The two reads this guard was written for, and each indirect path it follows.
    expect(found).toEqual(
      expect.arrayContaining([
        "academorix/reports/src/modules/digests/actions/weekly-digest.action.ts notifications.",
        "platform/tenancy/src/modules/add_on/actions/add-on-trials.action.ts billing.",
        "pay/commerce/src/modules/settings/listeners/settings-read.listener.ts recommendations.",
        "pay/commerce/src/modules/settings/services/settings-move.service.ts reporting.",
        "platform/service-kit/legacy-settings.ts platform.",
        "care/safety/src/modules/safety_admin/listeners/settings-read.listener.ts safety.",
      ]),
    );
  });

  it("fails a two-segment prefix however it reaches the read, and an untraceable one", () => {
    const found = problems(scanSettingsPrefixes(Object.keys(PLANTED), (f) => PLANTED[f]));
    for (const bad of [
      'direct.ts:3 reads settings with "notifications.weeklyDigest."',
      'constant.ts:3 reads settings with "safety.firstChunk."',
      'listed.ts:4 reads settings with "billing.addOns."',
      'helped.ts:4 reads settings with "frontDesk.latePickup."',
      "untraced.ts:3 the prefix `pick()` cannot be traced",
    ])
      expect(found.some((p) => p.includes(bad))).toBe(true);
    expect(found).toHaveLength(5);
  });

  it("passes the same shapes once each prefix is a module prefix", () => {
    const fixed: Record<string, string> = {};
    for (const [file, text] of Object.entries(PLANTED))
      if (file !== "/v/untraced.ts")
        fixed[file] = text
          .replace("notifications.weeklyDigest.", "notifications.")
          .replace("safety.firstChunk.", "safety.")
          .replace("billing.addOns.", "marketing.")
          .replace("frontDesk.latePickup.", "frontDesk.");
    expect(problems(scanSettingsPrefixes(Object.keys(fixed), (f) => fixed[f]))).toEqual([]);
  });
});
