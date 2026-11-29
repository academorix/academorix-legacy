// Academorix file contract:
// Purpose: builds the reviewable map of the "tools into the CLI" move: what every root package.json script becomes, where every file under tools/ goes, and who calls each tool today.
// Boundary: reads the git index and the working tree only; deterministic (sorted), so the committed plan is stable; never writes (the command does).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, extname, join, posix } from "node:path";
import {
  RUNWAY_BIN,
  fileGroups,
  generatedData,
  rootScripts,
  runwayCommands,
} from "../../config/tools-map.config.mjs";

export const CLI = "packages/academorix/cli";
export const TOOL_DIRS = [
  "scripts",
  "ci",
  "box",
  "bots",
  "runway",
  "codemods",
  "typescript-config",
];

/** Where callers can be: everything tracked, minus generated bulk, vendored skills and history (which only mention tools in prose). */
const SCOPE = [
  ".",
  ":(exclude)pnpm-lock.yaml",
  ":(exclude).generated",
  ":(exclude)docs/history",
  ":(exclude)docs/plans",
  ":(exclude)docs/api",
  ":(exclude)docs/privacy",
  ":(exclude).agents/skills",
  ":(exclude).agents/specs",
  ":(exclude)apps/e2e/api",
  ":(exclude)**/generated/**",
  ":(exclude)packages/academorix/cli",
];

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const lines = (text) => text.split("\n").filter(Boolean);

const CODE = new Set([".mjs", ".cjs", ".ts", ".mts", ".sh", ".js"]);
const isTest = (p) => /\.test\.[cm]?[jt]s$|\.test\.sh$/.test(p) || /(^|\/)__tests__\//.test(p);

/** @returns {"test" | "fixture" | "lib" | "script" | "types" | "data" | "doc" | "config"} */
export function kindOf(path) {
  const ext = extname(path);
  if (
    /(^|\/)(fixtures|migration-safety-fixtures)\//.test(path) ||
    path.endsWith("__tests__/fixtures.mjs")
  )
    return "fixture";
  if (isTest(path)) return "test";
  if (path.endsWith(".d.mts")) return "types";
  if (ext === ".md") return "doc";
  if (!CODE.has(ext) && ext !== "") return "data";
  if (
    /\/lib\/|\/checks\/|^tools\/runway\/src\/|^tools\/bots\/linear-bridge\/(?!cli\.)|^tools\/scripts\/codemods\/(rules|conversions|to-declaration|move-plans)\/|^tools\/ci\/runway-lib\.mjs$/.test(
      path,
    )
  )
    return "lib";
  return "script";
}

export function groupOf(path) {
  for (const [re, group] of fileGroups) if (re.test(path)) return group;
  return null;
}

/** Where one tool file goes. */
export function targetOf(path, group, kind) {
  const base = basename(path);
  if (group === "typescript-config") return `packages/academorix/typescript-config/${base}`;
  const ext = extname(base);
  const stem = base.slice(0, base.length - ext.length).replace(/\.test$/, "");
  // keep the path under the tool's own folder for the nested tools, so two files with one name never meet
  const nested =
    /^tools\/(bots|runway|codemods|ci\/migration-safety-fixtures|scripts\/(secrets|rls-audit|codemods))\//.test(
      path,
    )
      ? posix
          .relative(`tools/${path.split("/")[1]}`, dirname(path))
          .replace(/^\.$/, "")
          .replace(/(^|\/)(lib|__tests__|checks|bin)(\/|$)/g, "$1")
      : "";
  const sub = nested
    .replace(/^(scripts\/)?(secrets|rls-audit|codemods)\/?/, "")
    .replace(/^\/|\/$/g, "");
  const within = (root) =>
    posix.join(
      root,
      group,
      nested && group !== "secrets" ? nested : "",
      sub && group === "secrets" ? sub : "",
    );
  switch (kind) {
    case "script":
      if (ext === "" || ext === ".sh")
        return `${within(`${CLI}/src/scripts`)}/${base}`.replace(/\/\//g, "/"); // an extensionless script keeps its name
      return `${within(`${CLI}/src/scripts`)}/${stem}.script${ext}`.replace(/\/\//g, "/");
    case "lib":
      return `${within(`${CLI}/src/core`)}/${stem}.function${ext}`.replace(/\/\//g, "/");
    case "types":
      return `${within(`${CLI}/src/core`)}/${stem.replace(/\.d$/, "")}.function.d.mts`.replace(
        /\/\//g,
        "/",
      );
    case "test":
      if (ext === ".sh") return `${within(`${CLI}/__tests__`)}/${base}`.replace(/\/\//g, "/");
      return `${within(`${CLI}/__tests__`)}/${stem}.test${ext}`.replace(/\/\//g, "/");
    case "fixture":
      return `${CLI}/__tests__/fixtures/${group}/${path.replace(/^tools\/[^/]+\//, "")}`;
    case "doc":
      return `${within(`${CLI}/src/scripts`)}/${base}`.replace(/\/\//g, "/");
    default:
      return generatedData.has(path)
        ? `.generated/${base}`
        : `${within(`${CLI}/src/config`)}/${base}`.replace(/\/\//g, "/");
  }
}

/** Splits a script body into steps of argv: `a && b || true`; marks bodies that need a shell. */
export function parseBody(body) {
  const needsShell = /\$\{|\$\(|\*|\|(?!\|)|>/.test(body.replace(/--filter=@[\w/-]+/g, ""));
  const steps = body.split(/\s&&\s/).map((part) => {
    const tolerant = /\s\|\|\strue$/.test(part);
    const text = part.replace(/\s\|\|\strue$/, "");
    return {
      argv: text.split(/\s+/).filter(Boolean),
      ...(tolerant ? { tolerateFailure: true } : {}),
    };
  });
  return { steps, ...(needsShell ? { shell: true } : {}) };
}

function resolveRootScripts(root) {
  const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};
  const out = {};
  const undecided = [];
  const commands = new Map();
  for (const [name, body] of Object.entries(scripts)) {
    const rule = rootScripts[name];
    if (rule === undefined) {
      undecided.push(name);
      continue;
    }
    if (rule === "keep") out[name] = { keep: true, body };
    else if (rule.startsWith("keep: ")) out[name] = { keep: true, body: rule.slice(6), was: body };
    else if (rule.startsWith("test "))
      out[name] = { command: `test ${rule.slice(5)}`, kind: "test-run", was: body };
    else {
      const [group, ...rest] = rule.split(" ");
      const named = rest[0] && !rest[0].startsWith("--");
      const cmd = named ? rest[0] : null;
      const args = named ? rest.slice(1) : rest;
      const command = cmd ? `${group} ${cmd}` : group;
      const parsed = parseBody(body);
      out[name] = { command: [command, ...args].join(" "), was: body, ...parsed };
      const entry = commands.get(command) ?? { command, replaces: [], impl: [] };
      entry.replaces.push(name);
      for (const step of parsed.steps) {
        const file =
          step.argv.find((a) => /^tools\/.+\.(mjs|sh|ts|cjs)$/.test(a)) ??
          step.argv.find((a) => /^(packages|apps)\/.+\.mjs$/.test(a));
        if (file && !entry.impl.includes(file)) entry.impl.push(file);
        if (!file)
          entry.passthrough = [
            ...new Set([...(entry.passthrough ?? []), step.argv.slice(0, 3).join(" ")]),
          ];
      }
      commands.set(command, entry);
    }
  }
  return {
    rootScripts: out,
    undecided,
    commands: [...commands.values()].sort((a, b) => a.command.localeCompare(b.command)),
  };
}

const CATEGORIES = [
  ["workflow", /^\.github\/workflows\//],
  ["action", /^\.github\/actions\//],
  ["lefthook", /^lefthook\.yml$/],
  ["root-package", /^package\.json$/],
  ["unit-package", /(^|\/)package\.json$/],
  ["docs", /^(docs\/|llms\.txt$)|\.md$/],
  ["agents", /^\.(agents|claude)\//],
  ["tools", /^tools\//],
  ["config", /\.(ya?ml|jsonc?|toml)$/],
];
const categoryOf = (file) => CATEGORIES.find(([, re]) => re.test(file))?.[0] ?? "code";

/** Who refers to each tool path and each root script name, by category. Tools' own references to each other are counted under "tools". */
function findCallers(root, toolFiles, scriptNames) {
  const patterns = toolFiles.filter((f) => !isTest(f) && !f.endsWith(".d.mts"));
  const callers = {};
  const add = (key, file) => {
    const cat = categoryOf(file);
    ((callers[key] ??= {})[cat] ??= new Set()).add(file);
  };
  const run = (args) => {
    try {
      return lines(git(root, "grep", "-n", ...args));
    } catch (error) {
      if (error.status === 1) return [];
      throw new Error(
        `git grep failed (status ${error.status}, signal ${error.signal}): ${String(error.stderr).slice(0, 300)}`,
        { cause: error },
      );
    }
  };
  const byPath = run(["-I", "-F", ...patterns.flatMap((p) => ["-e", p]), "--", ...SCOPE]);
  for (const line of byPath) {
    const [file, , ...rest] = line.split(":");
    const text = rest.join(":");
    for (const p of patterns) if (text.includes(p)) add(p, file);
  }
  const names = [...scriptNames]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const byName = run([
    "-I",
    "-E",
    `pnpm (run )?(${names.join("|")})([^:A-Za-z0-9_-]|$)`,
    "--",
    ...SCOPE,
  ]);
  const re = new RegExp(`pnpm (?:run )?(${names.join("|")})(?![:A-Za-z0-9_-])`, "g");
  for (const line of byName) {
    const [file, , ...rest] = line.split(":");
    for (const m of rest.join(":").matchAll(re)) add(`pnpm ${m[1]}`, file);
  }
  const out = {};
  for (const key of Object.keys(callers).sort()) {
    out[key] = Object.fromEntries(
      Object.entries(callers[key])
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([cat, set]) => [cat, [...set].sort()]),
    );
  }
  return out;
}

/** A file left at an old path by the shims phase (never a tool to move). */
export function isShim(root, path) {
  try {
    return readFileSync(join(root, path), "utf8").includes("temporary shim (ACA-2841)");
  } catch {
    return false;
  }
}

export function buildToolsPlan(root) {
  const toolFiles = lines(git(root, "ls-files", ...TOOL_DIRS.map((d) => `tools/${d}`)))
    .sort()
    .filter((p) => !isShim(root, p));
  const scriptsPart = resolveRootScripts(root);
  const files = {};
  const undecidedFiles = [];
  const targets = new Map();
  for (const path of toolFiles) {
    const kind = kindOf(path);
    const group = groupOf(path);
    if (!group) {
      undecidedFiles.push(path);
      continue;
    }
    const to = targetOf(path, group, kind);
    if (targets.has(to)) throw new Error(`two files go to ${to}: ${targets.get(to)} and ${path}`);
    targets.set(to, path);
    files[path] = { to, kind, group };
  }
  const byGroup = {};
  for (const f of Object.values(files)) byGroup[f.group] = (byGroup[f.group] ?? 0) + 1;
  const names = Object.keys(scriptsPart.rootScripts);
  const callers = findCallers(root, toolFiles, names);
  const externalRisk = Object.entries(files)
    .filter(
      ([p]) =>
        p.startsWith("tools/box/") ||
        p.endsWith(".sh") ||
        /^tools\/ci\/(wait-for-check|ensure-gh|secret-scan)/.test(p),
    )
    .map(([p, f]) => ({ from: p, to: f.to }));
  // every runnable tool that no root script reaches still gets a command, so units, workflows and the box can call it: `<group> <name>`
  const runwayCmds = Object.entries(runwayCommands).map(([name, [impl, ...fixedArgs]]) => ({
    command: `runway ${name}`,
    impl: [impl],
    ...(fixedArgs.length ? { fixedArgs } : {}),
  }));
  const covered = new Set([...scriptsPart.commands.flatMap((c) => c.impl), RUNWAY_BIN]);
  const taken = new Set([
    ...scriptsPart.commands.map((c) => c.command),
    ...runwayCmds.map((c) => c.command),
  ]);
  const extraCommands = [];
  for (const [path, f] of Object.entries(files)) {
    if (f.kind !== "script" || covered.has(path)) continue;
    const base = basename(path).replace(/\.[^.]+$/, "");
    const stem = base.startsWith(`${f.group}-`) ? base.slice(f.group.length + 1) : base;
    let command = `${f.group} ${stem}`;
    // two tools with one name (a .mjs and a .sh): the second takes its extension as a suffix
    if (taken.has(command)) command = `${command}-${extname(path).slice(1)}`;
    const entry = { command, impl: [path] };
    taken.add(command);
    extraCommands.push(entry);
  }
  extraCommands.push(...runwayCmds);
  extraCommands.sort((a, b) => a.command.localeCompare(b.command));
  const commandTree = {};
  for (const c of scriptsPart.commands) {
    const [group, name = "(default)"] = c.command.split(" ");
    (commandTree[group] ??= {})[name] = c.replaces;
  }
  for (const c of extraCommands) {
    const [group, name] = c.command.split(" ");
    (commandTree[group] ??= {})[name] ??= ["(tool file, no root script)"];
  }
  const callerSummary = {};
  for (const cats of Object.values(callers))
    for (const [cat, fs] of Object.entries(cats))
      fs.forEach((f) => (callerSummary[cat] ??= new Set()).add(f));
  const rootAfter = Object.fromEntries(
    Object.entries(scriptsPart.rootScripts)
      .filter(([, v]) => v.keep)
      .map(([k, v]) => [k, v.body]),
  );
  return {
    version: 1,
    note: "Plan for ACA-2841 step 5 (REVIEW). Nothing in it is applied. Every path is a git mv; imports and references are rewritten by the apply step; the proof is an unchanged API inventory and generated client.",
    layout: {
      "packages/academorix/cli/src/commands/<group>/<name>.command.mjs":
        "one thin command per tool (defineCommand + run the moved script with the same arguments)",
      "packages/academorix/cli/src/scripts/<group>/<name>.script.<ext>":
        "a runnable tool, moved whole (behaviour unchanged)",
      "packages/academorix/cli/src/core/<group>/<name>.function.mjs":
        "code a tool imports (lib/, checks/, runway/src, linear-bridge modules)",
      "packages/academorix/cli/src/config/<group>/":
        "hand-kept data (budgets, allowlists, manifests)",
      ".generated/": "machine-written baselines (repo-level files)",
      "packages/academorix/cli/__tests__/<group>/":
        "every tool test, mirrored by group; fixtures under __tests__/fixtures/<group>/",
    },
    summary: {
      rootScripts: Object.keys(scriptsPart.rootScripts).length,
      kept: Object.values(scriptsPart.rootScripts).filter((s) => s.keep).length,
      commands: scriptsPart.commands.length + extraCommands.length,
      commandsFromRootScripts: scriptsPart.commands.length,
      commandsFromToolFiles: extraCommands.length,
      toolFiles: toolFiles.length,
      planned: Object.keys(files).length,
      undecided: undecidedFiles.length + scriptsPart.undecided.length,
      filesByGroup: Object.fromEntries(Object.entries(byGroup).sort()),
    },
    rootPackageScriptsAfter: rootAfter,
    commandTree: Object.fromEntries(Object.entries(commandTree).sort()),
    callerSummary: Object.fromEntries(
      Object.entries(callerSummary)
        .sort()
        .map(([k, v]) => [k, v.size]),
    ),
    rootScripts: scriptsPart.rootScripts,
    commands: scriptsPart.commands,
    extraCommands,
    undecided: { rootScripts: scriptsPart.undecided, files: undecidedFiles },
    files,
    callers,
    externalCallerCandidates: {
      note: "Files run outside a checkout (the build box, runners, git hooks). The repo cannot see those callers: they are asked of the box owner.",
      shell: externalRisk,
    },
  };
}
