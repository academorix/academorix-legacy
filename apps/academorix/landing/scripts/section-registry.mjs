/**
 * Reads the landing's section registry (`src/components/land/sections/registry.tsx`) as SOURCE and
 * returns every section `_type` it can draw. Pure static analysis (the TypeScript parser, no
 * component is imported), so the content loader's shape guard (`src/constants/marketing/content/shape.constant.ts`)
 * can be generated from the registry and a test can prove the two never drift.
 *
 * It follows the spreads: `RENDERERS = { ...LAND_CORE, ...AREA_SECTIONS }` → the object literals
 * those names are declared as, in their own files, through relative imports.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(join(WEB, "package.json"))("typescript");

const REGISTRY = join(WEB, "src", "components", "land", "sections", "registry.tsx");
const ROOT_CONST = "RENDERERS";

/** A relative module specifier → the file it resolves to (`.ts`, `.tsx`, `/index.ts(x)`). */
function resolveModule(from, spec) {
  const base = resolve(dirname(from), spec);
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  throw new Error(`section-registry: cannot resolve "${spec}" from ${from}`);
}

const parsed = new Map();
function parse(file) {
  if (!parsed.has(file)) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const consts = new Map();
    const imports = new Map();
    for (const n of sf.statements) {
      if (ts.isVariableStatement(n)) {
        for (const d of n.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
        }
      } else if (ts.isImportDeclaration(n) && n.importClause?.namedBindings) {
        const b = n.importClause.namedBindings;
        const spec = n.moduleSpecifier.text;
        if (ts.isNamedImports(b) && spec.startsWith(".")) {
          for (const e of b.elements)
            imports.set(e.name.text, { spec, name: (e.propertyName ?? e.name).text });
        }
      }
    }
    parsed.set(file, { consts, imports });
  }
  return parsed.get(file);
}

function unwrap(e) {
  while (
    e &&
    (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e))
  )
    e = e.expression;
  return e;
}

/** The property names of the object literal `name` declared (or imported) in `file`. */
function keysOf(file, name, seen = new Set()) {
  const id = `${file}#${name}`;
  if (seen.has(id)) return [];
  seen.add(id);
  const { consts, imports } = parse(file);
  if (!consts.has(name)) {
    const imp = imports.get(name);
    if (!imp) throw new Error(`section-registry: "${name}" is not declared in ${file}`);
    return keysOf(resolveModule(file, imp.spec), imp.name, seen);
  }
  const obj = unwrap(consts.get(name));
  // `export const SECTIONS = PRICING_SECTIONS as …` — an alias of another map.
  if (obj && ts.isIdentifier(obj)) return keysOf(file, obj.text, seen);
  if (!obj || !ts.isObjectLiteralExpression(obj))
    throw new Error(`section-registry: "${name}" in ${file} is not an object literal`);
  const keys = [];
  for (const p of obj.properties) {
    if (ts.isSpreadAssignment(p)) {
      const target = unwrap(p.expression);
      if (!ts.isIdentifier(target))
        throw new Error(`section-registry: unsupported spread in ${file}: ${p.getText()}`);
      keys.push(...keysOf(file, target.text, seen));
    } else if (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
      keys.push(p.name.text);
    } else {
      throw new Error(`section-registry: unsupported entry in ${file}: ${p.getText()}`);
    }
  }
  return keys;
}

/** Every section `_type` the landing can draw, sorted. */
export function registryTypes() {
  return [...new Set(keysOf(REGISTRY, ROOT_CONST))].sort();
}
