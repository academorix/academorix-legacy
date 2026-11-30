// Academorix file contract:
// Purpose: the naming rules of the strict layout check: every folder and file under apps, packages, services and workers is lowercase kebab-case (framework-required names only through the explicit lists), and a code file below a kind folder carries its kind (`<name>.<kind>.<ext>`).
// Boundary: pure functions over repository paths; reads and writes nothing. The lists live in config/structure/layout-rules.config.mjs; a new exception is a reviewed line there.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 7: file names and tests), ACA-2841 (Window B: naming rule)
import {
  FILE_ALLOW,
  FILE_NAME,
  FRAMEWORK_DIR_PATTERNS,
  FRAMEWORK_FILE_PATTERNS,
  KEBAB,
  KIND_FOLDERS,
  LAYERS,
  NAMING_EXEMPT,
  ROUTE_SEGMENT,
  ROUTE_TREE,
  SNAKE,
} from "../../../config/structure/layout-rules.config.mjs";

const CODE = /\.[cm]?[jt]sx?$/;
const TEST_OR_SPEC = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const GENERATED_FILE = /\.generated\.[cm]?[jt]sx?$/;
const SUPPORT_DIR = /^__[a-z0-9-]+__$/;

/** `FooBar_baz` -> `foo-bar-baz`: the kebab-case spelling to suggest. */
export function kebabOf(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase();
}

/** Whether one folder name is acceptable at `index` of a path (`segments`), as a kebab name, a snake module name or a framework name. */
function dirOk(name, segments, index) {
  if (KEBAB.test(name)) return true;
  if (FRAMEWORK_DIR_PATTERNS.some((p) => p.re.test(name))) return true;
  // a route folder of an app named like its URL (`llms.txt/route.ts`): below an `app` folder
  if (
    segments[0] === "apps" &&
    segments.slice(1, index).includes("app") &&
    ROUTE_SEGMENT.test(name)
  )
    return true;
  // a service module is the settings and table namespace: snake_case directly under src/modules
  return segments[index - 1] === "modules" && segments[index - 2] === "src" && SNAKE.test(name);
}

/** Whether one file name is acceptable (`segments` are the folders above it). */
function fileOk(name, dirs) {
  if (FILE_ALLOW.has(name) || FILE_NAME.test(name)) return true;
  for (const p of FRAMEWORK_FILE_PATTERNS)
    if (p.re.test(name) && (!p.under || [p.under].flat().some((d) => dirs.includes(d))))
      return true;
  // licence texts of vendored assets sit in a LICENSES/ folder under any name
  if (dirs.includes("LICENSES")) return true;
  // `<module>.settings.ts`, the module's settings file, spelled with the module's snake_case name
  const n = dirs.length;
  if (dirs[n - 3] === "src" && dirs[n - 2] === "modules" && name.endsWith(".settings.ts"))
    return SNAKE.test(name.slice(0, -".settings.ts".length));
  return false;
}

/**
 * naming: one finding per folder or file whose name is not lowercase kebab-case. A folder is reported once (not once per file inside it).
 * `skipUnits` are Python (foreign) units, whose names follow their language.
 */
export function namingFindings({ files, skipUnits = [] }) {
  const out = [];
  const seen = new Set();
  for (const f of files) {
    const segments = f.split("/");
    if (!LAYERS.includes(segments[0])) continue;
    if (skipUnits.some((u) => f.startsWith(`${u}/`))) continue;
    if (NAMING_EXEMPT.some((p) => p.re.test(f))) continue;
    for (let i = 1; i < segments.length - 1; i++) {
      const dir = segments.slice(0, i + 1).join("/");
      if (seen.has(dir)) continue;
      if (!dirOk(segments[i], segments, i)) {
        seen.add(dir);
        out.push({
          rule: "naming",
          path: dir,
          message: `folder \`${segments[i]}\` is not lowercase kebab-case (${kebabOf(segments[i])})`,
        });
      }
    }
    const name = segments.at(-1);
    if (!fileOk(name, segments.slice(0, -1)))
      out.push({
        rule: "naming",
        path: f,
        message: `file \`${name}\` is not lowercase kebab-case (<name>.<kind>.<ext>; ${kebabOf(name)})`,
      });
  }
  return out;
}

/**
 * kind-suffix: a code file below a kind folder (actions, queries, functions, constants, types, stores, listeners, events …) carries the
 * kind of that folder, `<name>.<kind>.<ext>`. The folder is the nearest one of the kinds above the file, inside the unit. `index.*`, `*.d.ts`,
 * generated files and tests (and anything under a `__tests__`-style folder) are skipped.
 */
export function kindSuffixFindings({ files, units, skipUnits = [] }) {
  const out = [];
  const unitPaths = units.map((u) => u.path).sort((a, b) => b.length - a.length);
  for (const f of files) {
    if (!LAYERS.includes(f.split("/")[0]) || !CODE.test(f)) continue;
    if (f.endsWith(".d.ts") || TEST_OR_SPEC.test(f) || GENERATED_FILE.test(f)) continue;
    const base = f.slice(f.lastIndexOf("/") + 1);
    if (/^index\.[cm]?[jt]sx?$/.test(base)) continue;
    if (skipUnits.some((u) => f.startsWith(`${u}/`))) continue;
    const unit = unitPaths.find((p) => f.startsWith(`${p}/`));
    const rel = unit ? f.slice(unit.length + 1) : f;
    const dirs = rel.split("/").slice(0, -1);
    if (dirs.some((d) => SUPPORT_DIR.test(d))) continue;
    // an app's route tree: its folders are URL segments (Expo Router, Next.js), never kind folders
    if (unit?.startsWith("apps/") && ROUTE_TREE.test(rel)) continue;
    let kind = null;
    for (let i = dirs.length - 1; i >= 0 && !kind; i--)
      if (Object.hasOwn(KIND_FOLDERS, dirs[i]))
        kind = { folder: dirs[i], kind: KIND_FOLDERS[dirs[i]] };
    if (!kind) continue;
    const stem = base.replace(CODE, "");
    if (stem.endsWith(`.${kind.kind}`) && stem.length > kind.kind.length + 1) continue;
    out.push({
      rule: "kind-suffix",
      path: f,
      message: `a file in ${kind.folder}/ is named <name>.${kind.kind}.${base.slice(base.lastIndexOf(".") + 1)}`,
    });
  }
  return out;
}
