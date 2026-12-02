// Academorix file contract:
// Purpose: replays `academorix structure apps --apply` on a scratch clone of the base commit and compares the result with the committed tree, so the restructure is proved reproducible by the CLI and its layout alone (every one-off pass and hand edit is a fixup or a regeneration step in apps-layout.json, or the tip is not the replay; the hand-written unit files of the standard, AGENTS.md and the like, are the layout's `authored` list: the tip owns them, the replay lays them over the base).
// Boundary: works only in a scratch folder that is new or empty (never the repository, never a folder that holds files); reads the repository with git and writes nothing in it; the replay runs the scratch clone's own CLI after the tip's CLI, tests and plan are laid over the base; installs only from the offline store, without lifecycle scripts.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 4) and packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";

/** What the tip owns besides the apps themselves: the CLI that does the move, its guide and structure tests, the committed plan, and the layout standard the check reads. */
export const OVERLAY = [
  "apps/academorix/docs/src/internal/standards/repo-layout.md",
  "packages/academorix/cli/AGENTS.md",
  "packages/academorix/cli/src",
  "packages/academorix/cli/__tests__/structure",
  ".generated/structure/apps.json",
];

/** The committed layout, which names each app's hand-written unit files (`authored`). */
export const LAYOUT_FILE = "packages/academorix/cli/src/config/structure/apps-layout.json";

const git = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
  });

/** True when `ref` holds `path` (a file or a folder). */
const holds = (cwd, ref, path) => {
  try {
    git(cwd, "cat-file", "-e", `${ref}:${path}`);
    return true;
  } catch {
    return false;
  }
};

/**
 * The hand-written files of the apps at `ref`: the `authored` list of each app in the layout committed there
 * (`["AGENTS.md"]` for `apps/academorix/cms` is `apps/academorix/cms/AGENTS.md`), none when that commit has no layout. The move does not
 * make them and does not touch them; the tip owns them, as it owns the CLI.
 */
export function authoredPaths(repoRoot, ref) {
  let text;
  try {
    text = git(repoRoot, "show", `${ref}:${LAYOUT_FILE}`);
  } catch {
    return [];
  }
  const apps = JSON.parse(text).apps ?? {};
  return Object.entries(apps).flatMap(([name, app]) =>
    (app.authored ?? []).map((file) => {
      if (
        typeof file !== "string" ||
        file === "" ||
        file.startsWith(".") ||
        file.startsWith("/") ||
        file.split("/").some((part) => part === ".." || part === "")
      )
        throw new Error(
          `apps/${name}: an authored file is a path inside the unit (a doc of a package nested in it too), not "${file}"`,
        );
      return `apps/${name}/${file}`;
    }),
  );
}

/** The committed products configuration (placements of units into product folders). */
export const PRODUCTS_FILE = "packages/academorix/cli/src/config/structure/apps-products.json";

/**
 * Where a path of the base layout is at `ref`: the unit placements of the products pass (`apps/academorix/cms` to `apps/academorix/cms`) map it,
 * a path that no placement covers stays where it is.
 */
export function placedPath(repoRoot, ref, path) {
  let text;
  try {
    text = git(repoRoot, "show", `${ref}:${PRODUCTS_FILE}`);
  } catch {
    return path;
  }
  for (const m of JSON.parse(text).placements ?? [])
    if (path === m.from || path.startsWith(`${m.from}/`)) return m.to + path.slice(m.from.length);
  return path;
}

/**
 * A scratch folder is an absolute path that does not exist or is empty, and is neither the repository, a folder
 * above it or inside it, the home folder nor a root of the disk. Returns the resolved path or throws.
 */
export function checkScratch(repoRoot, scratch) {
  if (typeof scratch !== "string" || scratch.length === 0 || !isAbsolute(scratch))
    throw new Error("the scratch folder must be an absolute path");
  const dir = resolve(scratch);
  const repo = resolve(repoRoot);
  const inside = (outer, inner) => inner === outer || inner.startsWith(`${outer}${sep}`);
  if (dir === sep || dir === resolve(homedir()) || inside(dir, repo) || inside(repo, dir))
    throw new Error(
      `the scratch folder ${dir} is the disk root, the home folder or overlaps the repository`,
    );
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory() || readdirSync(dir).length > 0)
      throw new Error(`the scratch folder ${dir} exists and is not empty`);
  }
  return dir;
}

const lastLines = (e) =>
  String(e.stderr ?? e.stdout ?? e.message)
    .trim()
    .split("\n")
    .slice(-12)
    .join("\n");

/** Installs the scratch clone's dependencies from the offline store, without lifecycle scripts. */
export function installOffline(dir) {
  try {
    execFileSync(
      "pnpm",
      [
        "install",
        "--frozen-lockfile",
        "--offline",
        "--ignore-scripts",
        "--config.verify-deps-before-run=false",
      ],
      { cwd: dir, stdio: ["ignore", "ignore", "pipe"], maxBuffer: 1 << 28 },
    );
  } catch (e) {
    throw new Error(`the offline install in ${dir} failed:\n${lastLines(e)}`, { cause: e });
  }
}

/** Runs the scratch clone's own `structure apps --apply`; returns `{ code, output }`. */
export function applyWithOwnCli(dir) {
  try {
    const output = execFileSync(
      process.execPath,
      ["packages/academorix/cli/bin/academorix.mjs", "structure", "apps", "--apply"],
      { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] },
    );
    return { code: 0, output };
  } catch (e) {
    return { code: typeof e.status === "number" ? e.status : 1, output: lastLines(e) };
  }
}

/**
 * Replays the apps restructure on `baseRef` and compares it with `tipRef`.
 * @param {{
 *   repoRoot: string, baseRef: string, tipRef?: string, scratch: string, keep?: boolean,
 *   overlay?: string[], install?: (dir: string) => void, apply?: (dir: string) => { code: number, output: string } | void,
 * }} opts `install` and `apply` default to the offline install and the scratch clone's own CLI (a test passes its own).
 * @returns {{ identical: boolean, base: string, tip: string, differs: string[], code: number, output: string, scratch: string }}
 */
export function replayApps({
  repoRoot,
  baseRef,
  tipRef = "HEAD",
  scratch,
  keep = false,
  overlay = OVERLAY,
  install = installOffline,
  apply = applyWithOwnCli,
}) {
  if (typeof baseRef !== "string" || baseRef.length === 0) throw new Error("name the base commit");
  const dir = checkScratch(repoRoot, scratch);
  const sha = (ref) => git(repoRoot, "rev-parse", "--verify", `${ref}^{commit}`).trim();
  const base = sha(baseRef);
  const tip = sha(tipRef);
  try {
    git(repoRoot, "clone", "--quiet", "--no-checkout", repoRoot, dir);
    if (!holds(dir, tip, "")) git(dir, "fetch", "--quiet", repoRoot, tip);
    git(dir, "config", "core.autocrlf", "false");
    git(dir, "checkout", "--quiet", "--detach", base);
    // the tip's CLI, its structure tests and the plan are laid over the base, so the replay runs what the tip would run;
    // the hand-written unit files the layout names (`authored`) come from the tip too
    for (const path of overlay) {
      if (holds(dir, base, path)) git(dir, "rm", "-rq", "--", path);
      if (holds(dir, tip, path)) git(dir, "checkout", tip, "--", path);
    }
    // an authored file is laid at the old place of its unit (the products pass moves it with the unit), from where the tip keeps it
    for (const path of authoredPaths(repoRoot, tip)) {
      const kept = placedPath(repoRoot, tip, path);
      if (holds(dir, base, path)) git(dir, "rm", "-rq", "--", path);
      if (!holds(dir, tip, kept)) continue;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), git(repoRoot, "show", `${tip}:${kept}`));
      git(dir, "add", "--", path);
    }
    install(dir);
    const run = apply(dir) ?? { code: 0, output: "" };
    git(dir, "add", "-A");
    const tree = git(dir, "write-tree").trim();
    const tipTree = git(repoRoot, "rev-parse", `${tip}^{tree}`).trim();
    const differs =
      tree === tipTree
        ? []
        : git(dir, "diff", "--cached", "--name-only", tip).split("\n").filter(Boolean).sort();
    return {
      identical: run.code === 0 && tree === tipTree,
      base,
      tip,
      differs,
      code: run.code,
      output: run.output,
      scratch: dir,
    };
  } finally {
    // the folder passed checkScratch: absolute, new or empty, not the repository, the home folder or a disk root
    if (!keep) rmSync(dir, { recursive: true, force: true });
  }
}
