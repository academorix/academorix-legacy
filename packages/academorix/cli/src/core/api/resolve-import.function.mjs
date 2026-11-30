// Academorix file contract:
// Purpose: resolves an import specifier of a services source file to the file it names, for the source readers (handler facts, organization guards): a relative path, or the `#lib/*` alias that points at services/platform/service-kit.
// Boundary: pure over an `exists(path)` predicate; names a `.ts` file or a folder's `index.ts`; any other specifier (a package, a node: builtin) answers null.
// Runtime: node
// Governing contract: services/tsconfig.json (`#lib/*` paths entry)
import { dirname, join, resolve } from "node:path";

const LIB_ALIAS = "#lib/";
const SERVICES_SEGMENT = "/services/";

/** True when `spec` is a path this resolver follows: relative, or the services `#lib/*` alias. */
export function isFollowedSpecifier(spec) {
  return spec.startsWith(".") || spec.startsWith(LIB_ALIAS);
}

/**
 * The file `spec` names when imported from `fromFile`, or null. `#lib/<x>` is services/platform/service-kit/<x>,
 * found from the services folder `fromFile` sits in (the first `/services/` of its path).
 */
export function resolveImport(fromFile, spec, exists) {
  let base;
  if (spec.startsWith(LIB_ALIAS)) {
    const at = fromFile.indexOf(SERVICES_SEGMENT);
    if (at < 0) return null;
    base = join(
      fromFile.slice(0, at + SERVICES_SEGMENT.length),
      "platform",
      "service-kit",
      spec.slice(LIB_ALIAS.length),
    );
  } else if (spec.startsWith(".")) {
    base = resolve(dirname(fromFile), spec);
  } else {
    return null;
  }
  for (const c of [`${base}.ts`, join(base, "index.ts")]) if (exists(c)) return c;
  return null;
}
