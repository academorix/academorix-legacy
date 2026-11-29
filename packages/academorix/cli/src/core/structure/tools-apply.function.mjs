// Academorix file contract:
// Purpose: applies the reviewed tools plan in three phases: `moves` (git mv of every tool file), `registry` (a thin command wrapper per tool, the registry rows and the old-name table), `rewrite` (every reference to a moved file or a removed root script, in workflows, hooks, package.json files, configs, docs and the moved files themselves).
// Boundary: idempotent (a second run changes nothing); only git mv and plain text edits; skips docs/history, docs/plans, docs/adr, docs/oversight, .agents/specs, .agents/skills, the lockfile and the plan itself; never touches a file's behaviour beyond the path it names.
// Runtime: node
// Governing contract: .generated/structure/tools.json (the plan the owner approved on 29 Nov, "go tools")
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fixups } from "../../config/tools-fixups.config.mjs";
import { BUILTIN_COMMANDS, RUNWAY_BIN, shimPaths } from "../../config/tools-map.config.mjs";
import { CLI, isShim, parseBody } from "./tools-plan.function.mjs";

const CLI_BIN = `${CLI}/bin/academorix.mjs`;
const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

/** Tracked text files whose references are rewritten: everything except history, records and binaries. */
const SKIP = [
  /^docs\/(history|plans|adr|oversight|policies)\//, // policies hold hash-pinned legal text: never edited here
  /^\.agents\/(specs|skills)\//,
  /^pnpm-lock\.yaml$/,
  /^\.generated\/structure\//,
  /^tools\/scripts\/codemods\/move-plans\//,
  /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|pdf|zip|mp4|mov|patch|lockb|wasm)$/i,
];

// ---- phase 1: moves ----------------------------------------------------------------------------------

export function pendingMoves(root, plan) {
  const tracked = new Set(git(root, "ls-files").split("\n"));
  return Object.keys(plan.files).filter((from) => tracked.has(from) && !isShim(root, from));
}

export function applyMoves(root, plan, { only } = {}) {
  const moved = [];
  for (const [from, { to, group }] of Object.entries(plan.files).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (only && group !== only) continue;
    if (!existsSync(join(root, from))) continue;
    mkdirSync(join(root, dirname(to)), { recursive: true });
    git(root, "mv", from, to);
    moved.push(from);
  }
  return moved;
}

// ---- phase 2: wrappers and registry ------------------------------------------------------------------

/** One step of an old script body, with every path mapped to its new place and every `pnpm <old script>` turned into the command. */
function translateStep(plan, step) {
  const argv = step.argv;
  if (step.shell)
    return { shell: step.shell, ...(step.tolerateFailure ? { tolerateFailure: true } : {}) };
  const out = argv.map((tok) => {
    const mapped = plan.files[tok.replace(/^\.\//, "")]
      ? `@repo/${plan.files[tok.replace(/^\.\//, "")].to}`
      : tok;
    return tok.startsWith("./") && !mapped.startsWith("@repo/") ? tok : mapped;
  });
  if (out[0] === "pnpm" && plan.rootScripts[out[1]]?.command && !plan.rootScripts[out[1]].keep) {
    return {
      argv: [
        "node",
        `@repo/${CLI_BIN}`,
        ...plan.rootScripts[out[1]].command.split(" "),
        ...out.slice(2),
      ],
      ...(step.tolerateFailure ? { tolerateFailure: true } : {}),
    };
  }
  return { argv: out, ...(step.tolerateFailure ? { tolerateFailure: true } : {}) };
}

/** The spec of every command: { group, name, summary, spec: { default, variants } | { tests } }. */
export function buildCommandSpecs(plan) {
  const specs = new Map();
  const get = (command, summary) => {
    if (!specs.has(command)) {
      const [group, name = "default"] = command.split(" ");
      specs.set(command, { group, name, summary, spec: {} });
    }
    return specs.get(command);
  };
  for (const [script, rule] of Object.entries(plan.rootScripts)) {
    // a kept root script whose new body only calls the CLI (`verify`): its old body is the command
    const calls = rule.keep && rule.was && /^pnpm academorix (\w[\w-]*)$/.exec(rule.body);
    if (calls) {
      const entry = get(calls[1], `${calls[1]} (was root script ${script})`);
      entry.spec.default = parseBody(rule.was).steps.map((s) => translateStep(plan, s));
      continue;
    }
    if (rule.keep) continue;
    const [group, ...words] = rule.command.split(" ");
    if (rule.kind === "test-run") {
      const name = words[0];
      get(`test ${name}`, `run the ${name} tool tests`).spec = { tests: name };
      continue;
    }
    const flags = words.filter((w) => w.startsWith("--"));
    const named = words.find((w) => !w.startsWith("--"));
    const command = named ? `${group} ${named}` : group;
    if (BUILTIN_COMMANDS.has(command)) continue;
    const entry = get(command, `${command} (was root script ${script})`);
    const steps = rule.steps.map((s) =>
      translateStep(plan, { ...s, ...(rule.shell ? { shell: rule.was } : {}) }),
    );
    if (flags.length) (entry.spec.variants ??= {})[flags[0]] = steps;
    else entry.spec.default = steps;
  }
  for (const c of plan.extraCommands) {
    if (BUILTIN_COMMANDS.has(c.command)) continue;
    const [impl] = c.impl;
    const dest = plan.files[impl]?.to;
    const entry = get(c.command, `${c.command} (runs ${posix.basename(impl)})`);
    const ext = posix.extname(impl);
    const program = ext === ".sh" || ext === "" ? "bash" : "node";
    entry.spec.default = [{ argv: [program, `@repo/${dest}`, ...(c.fixedArgs ?? [])] }];
  }
  get("test all", "run every tool test").spec = { tests: "all" };
  return [...specs.values()].sort((a, b) =>
    `${a.group} ${a.name}`.localeCompare(`${b.group} ${b.name}`),
  );
}

const q = (s) => JSON.stringify(s);

function wrapperText({ group, name, summary, spec }) {
  const body = JSON.stringify(spec, null, 2).replace(/\n/g, "\n  ");
  return `// Academorix file contract:
// Purpose: \`academorix ${group}${name === "default" ? "" : ` ${name}`}\`: ${summary}.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by \`academorix structure tools --apply\`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = ${body};

export default defineCommand({
  group: ${q(group)},
  name: ${q(name)},
  summary: ${q(summary)},
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
`;
}

function write(root, rel, text) {
  const abs = join(root, rel);
  // a file already formatted by oxfmt counts as unchanged: only whitespace, quotes and trailing commas differ
  const bare = (t) => t.replace(/[\s"',]/g, "");
  if (existsSync(abs) && bare(readFileSync(abs, "utf8")) === bare(text)) return false;
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, text);
  return true;
}

export function applyRegistry(root, plan) {
  const specs = buildCommandSpecs(plan);
  const written = [];
  for (const s of specs)
    if (write(root, `${CLI}/src/commands/${s.group}/${s.name}.command.mjs`, wrapperText(s)))
      written.push(`${s.group} ${s.name}`);
  const rows = specs
    .map(
      (s) => `  {
    group: ${q(s.group)},
    name: ${q(s.name)},
    summary: ${q(s.summary)},
    load: () => import("./${s.group}/${s.name}.command.mjs"),
  },`,
    )
    .join("\n");
  write(
    root,
    `${CLI}/src/commands/tools.registry.mjs`,
    `// Academorix file contract:
// Purpose: the registry rows of the commands that wrap the moved tools (one row per \`src/commands/<group>/<name>.command.mjs\` written by the tools move).
// Boundary: data only; written by \`academorix structure tools --apply\`.
// Runtime: node
// Governing contract: .generated/structure/tools.json

/** @type {import("../contracts/command.contract.mjs").RegistryEntry[]} */
export const toolCommands = [
${rows}
];
`,
  );
  const legacy = {};
  for (const [script, rule] of Object.entries(plan.rootScripts).sort(([a], [b]) =>
    a.localeCompare(b),
  ))
    if (!rule.keep) legacy[script] = rule.command;
  write(
    root,
    `${CLI}/src/config/legacy-scripts.config.mjs`,
    `// Academorix file contract:
// Purpose: the old root package.json script names and the commands they became: \`academorix gen:client\` runs \`gen client\` and says so.
// Boundary: data only; written by \`academorix structure tools --apply\`, never by hand.
// Runtime: node
// Governing contract: .generated/structure/tools.json
export const legacyScripts = ${JSON.stringify(legacy, null, 2)};
`,
  );
  return { written: written.length, commands: specs.length };
}

/** The tools-move code and tables name the old paths on purpose. */
const OWN = new Set([
  `${CLI}/src/config/tools-map.config.mjs`,
  `${CLI}/src/config/tools-fixups.config.mjs`,
  `${CLI}/src/config/legacy-scripts.config.mjs`,
  `${CLI}/src/core/structure/tools-plan.function.mjs`,
  `${CLI}/src/core/structure/tools-apply.function.mjs`,
  `${CLI}/src/commands/structure/tools.command.mjs`,
  `${CLI}/__tests__/core/structure/tools-plan.test.mjs`,
  `${CLI}/__tests__/core/structure/tools-apply.test.mjs`,
]);

// ---- phase 3: references -----------------------------------------------------------------------------

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const DATA = /\.(json|jsonc|ya?ml|sh|toml)$/;
const MD = /\.(md|mdx)$/;
const TOKEN = /(?<![\w./@~-])(\.{1,2}\/[\w@.\-/*]*)/g;
const EXT = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".mjs",
  ".json",
  "/index.ts",
  "/index.tsx",
  "/index.js",
];

/** First command that runs a script file, for `node tools/ci/x.mjs` -> `check x`. */
function fileCommands(plan) {
  const map = new Map();
  for (const c of [...plan.commands, ...plan.extraCommands]) {
    if (!c.impl?.length || c.fixedArgs?.length) continue;
    for (const f of c.impl)
      if (!map.has(f) && plan.files[f]?.kind === "script") map.set(f, c.command);
  }
  return map;
}

/** The command a header names when the file's first command is not the one that writes it. */
const HEADER_COMMAND = { "tools/scripts/cast-baseline.mjs": "gen casts-baseline" };

/** Reserved node flags that take a path: a script path after them is a loader, not the program. */
const VALUE_FLAGS = new Set([
  "--import",
  "--require",
  "-r",
  "--loader",
  "--experimental-loader",
  "-e",
  "--eval",
  "-p",
  "--print",
  "--conditions",
  "-C",
]);

export function rewriteReferences(root, plan, { dry = false } = {}) {
  const tracked = git(root, "ls-files").split("\n").filter(Boolean);
  const oldToNew = new Map(Object.entries(plan.files).map(([o, v]) => [o, v.to]));
  const newToOld = new Map([...oldToNew].map(([o, n]) => [n, o]));
  const oldOf = (f) => newToOld.get(f) ?? f;
  const mapPath = (p) => oldToNew.get(p) ?? p;
  // old tree: every tracked path as it was before the moves
  const oldSet = new Set(tracked.map(oldOf));
  const oldDirs = new Set(["."]);
  for (const f of oldSet)
    for (let d = posix.dirname(f); d !== "." && !oldDirs.has(d); d = posix.dirname(d))
      oldDirs.add(d);
  const resolveOld = (p) => {
    for (const e of EXT) if (oldSet.has(p + e)) return { path: p + e, ext: e };
    if (oldDirs.has(p)) return { path: p, ext: "" };
    return null;
  };
  const cmdOf = fileCommands(plan);
  // a folder whose files all moved together keeps one new place (fixtures): old folder -> new folder, or null
  const dirMap = new Map();
  const mapDir = (d) => {
    if (dirMap.has(d)) return dirMap.get(d);
    let found = null;
    for (const [from, to] of oldToNew) {
      if (!from.startsWith(`${d}/`)) continue;
      const suffix = from.slice(d.length);
      if (!to.endsWith(suffix)) {
        found = null;
        break;
      }
      const candidate = to.slice(0, -suffix.length);
      if (found !== null && found !== candidate) {
        found = null;
        break;
      }
      found = candidate;
    }
    dirMap.set(d, found);
    return found;
  };
  const oldPaths = [...oldToNew.keys()].sort((a, b) => b.length - a.length);
  const pathRe = new RegExp(
    `(?<![\\w@.-])(?<!\\.{1,2}\\/)(${oldPaths.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-]|\\.[\\w])`,
    "g",
  );
  const names = Object.entries(plan.rootScripts)
    .filter(([, r]) => !r.keep)
    .map(([n]) => n)
    .sort((a, b) => b.length - a.length);
  const nameRe = new RegExp(
    `\\bpnpm (?:run )?(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w:-])`,
    "g",
  );
  const invokeRe = new RegExp(
    `\\b(node|bash|sh)((?:\\s+-[\\w-]+(?:=\\S+)?)*)\\s+((?:\\.{1,2}\\/)*)(${oldPaths.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-]|\\.[\\w])`,
    "g",
  );
  const headerRe = new RegExp(
    `((?:[Cc]ode [Gg]|[Gg])enerated by|GENERATED by) (${oldPaths
      .filter((p) => cmdOf.has(p) && !p.endsWith(".sh"))
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|")})(?![\\w-]|\\.[\\w])`,
    "g",
  );
  const bareRe = new RegExp(
    `(?<=^|\\brun:\\s*|\\|\\s*|&&\\s*|;\\s*|\\bexec\\s+)((?:\\.{1,2}\\/)*)(${oldPaths
      .filter((p) => cmdOf.has(p) && p.endsWith(".sh"))
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|")})(?![\\w-]|\\.[\\w])`,
    "gm",
  );

  const changed = [];
  for (const file of tracked) {
    const oldFile = oldOf(file);
    if (SKIP.some((re) => re.test(file) || re.test(oldFile))) continue;
    if (
      OWN.has(file) ||
      (file.startsWith(`${CLI}/src/commands/`) && file.endsWith("tools.registry.mjs"))
    )
      continue;
    if (
      !CODE.test(file) &&
      !DATA.test(file) &&
      !MD.test(file) &&
      !/(^|\/)[^./]+$/.test(file) &&
      !/(^|\/)\.[\w-]+$/.test(file)
    )
      continue;
    let text;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue;
    }
    if (text.includes("\0")) continue;
    const src = text;
    const oldDir = posix.dirname(oldFile);
    const newDir = posix.dirname(file);
    const asDoc = MD.test(file);

    // the legal modules are pinned by hash (FIG-88, the frozen v1.0 text): their header keeps the old path byte for byte
    text = text.replace(
      /then run (\\?)`node tools\/scripts\/(legal-v1|legal-v22)\.mjs\1`/g,
      "then run $1`node @@FROZEN_$2@@$1`",
    );
    text = text
      .replaceAll("GENERATED by tools/scripts/legal-v1.mjs", "GENERATED by @@FROZEN_L1@@")
      .replaceAll("GENERATED by tools/scripts/legal-v22.mjs", "GENERATED by @@FROZEN_L22@@");

    // 0. a generator's "generated by" line names the command, not the script's path (a long path would also overflow the header's line)
    text = text.replace(
      headerRe,
      (m, lead, p) => `${lead} pnpm academorix ${HEADER_COMMAND[p] ?? cmdOf.get(p) ?? p}`,
    );

    // 1. root script names: `pnpm gen:client:check` -> `pnpm academorix gen client --check`
    text = text.replace(nameRe, (m, n) => `pnpm academorix ${plan.rootScripts[n].command}`);

    // the same command twice in one header ("generated by pnpm academorix gen x - do not edit. `pnpm academorix gen x` rewrites it.") says it once
    text = text.replace(
      /(pnpm academorix ([\w -]+?) - do not edit\.) `pnpm academorix \2` rewrites it\./g,
      "$1",
    );

    // 2. a command line that runs a moved script: `node tools/ci/x.mjs a` -> `node <prefix>packages/academorix/cli/bin/academorix.mjs ci x a`
    const inTests = file.includes("/__tests__/");
    text = text.replace(invokeRe, (m, interp, flags, prefix, p) => {
      if (inTests) return m; // a test names the script's path the same way the code under test does

      if (flags && flags.split(/\s+/).some((f) => VALUE_FLAGS.has(f))) return m;
      if (p === RUNWAY_BIN)
        return asDoc ? "pnpm academorix runway" : `node ${prefix}${CLI_BIN} runway`;
      const cmd = cmdOf.get(p);
      if (!cmd) return m;
      return asDoc ? `pnpm academorix ${cmd}` : `node ${prefix}${CLI_BIN} ${cmd}`;
    });
    // a script run directly by a workflow or hook (`run: tools/ci/x.sh`): not in code, where the same text is a path handed to a spawn
    if (!CODE.test(file))
      text = text.replace(bareRe, (m, prefix, p) => {
        const cmd = cmdOf.get(p);
        if (!cmd) return m;
        return asDoc ? `pnpm academorix ${cmd}` : `node ${prefix}${CLI_BIN} ${cmd}`;
      });

    // 3. any other mention of a moved path (data files, imports by full path, prose)
    text = text.replace(pathRe, (m, p) => mapPath(p));

    // 4. relative specifiers and paths that cross a moved file, and root-depth idioms, in this file's new place
    const fix = (s) => {
      const cut = s.search(/[#?]/);
      const pathPart = cut === -1 ? s : s.slice(0, cut);
      const tail = cut === -1 ? "" : s.slice(cut);
      const trailing = pathPart.endsWith("/") && pathPart.length > 2 ? "/" : "";
      const target = posix.normalize(posix.join(oldDir, pathPart)).replace(/(.)\/$/, "$1");
      if (target.startsWith("..")) return s;
      const hit = resolveOld(target);
      if (!hit) return s;
      // a folder of tools/ that no file moved to as a whole (`./` in a regex, `../..` from inside tools/) has no new place
      const isDir = hit.path === target && oldDirs.has(target);
      if (isDir && target.startsWith("tools") && !mapDir(target)) return s;
      const newTarget = isDir ? (mapDir(target) ?? target) : mapPath(target);
      if (newTarget === target && newDir === oldDir) return s;
      const toFile = hit.ext
        ? posix.relative(newDir, mapPath(hit.path)).slice(0, -hit.ext.length)
        : null;
      let rel = (toFile ?? posix.relative(newDir, newTarget)) || ".";
      if (!rel.startsWith(".")) rel = `./${rel}`;
      return rel + trailing + tail;
    };
    if (CODE.test(file) || DATA.test(file) || /(^|\/)[^./]+$/.test(file))
      text = text.replace(TOKEN, (m, s) => fix(s));
    else
      text = text
        .replace(/\]\((\.{1,2}\/[^)\s]+)\)/g, (m, s) => (fix(s) === s ? m : `](${fix(s)})`))
        .replace(/`(\.{1,2}\/[^`\s]+)`/g, (m, s) => (fix(s) === s ? m : `\`${fix(s)}\``));
    if (oldDir !== newDir) {
      // `join(here, "..", "..")` and `"$(dirname "${BASH_SOURCE[0]}")/../.."`: the climb to the repository root changes with the folder's depth
      const climb = (k) => {
        const target = posix.normalize(
          posix.join(oldDir, Array.from({ length: k }, () => "..").join("/")),
        );
        if (target !== ".") return null;
        const rel = posix.relative(newDir, ".");
        return rel.split("/").every((x) => x === "..") ? rel.split("/").length : null;
      };
      // only a climb from the file's own folder: `join(here, "..", "..")`, not `join(someDir, "..", "..")`
      text = text.replace(
        /((?:\b(?:here|HERE|__dirname)|import\.meta\.dirname|dirname\(fileURLToPath\(import\.meta\.url\)\))\s*,\s*)((?:(["'])\.\.\3\s*,\s*)*)(["'])\.\.\4/g,
        (m, base, lead, _q, quote) => {
          const k = (m.match(/\.\./g) ?? []).length;
          const next = climb(k);
          if (!next || next === k) return m;
          return base + Array.from({ length: next }, () => `${quote}..${quote}`).join(", ");
        },
      );
      text = text.replace(
        /(dirname\s+"?\$\{?(?:BASH_SOURCE(?:\[0\])?|0)\}?"?\)?)((?:\/\.\.)+)/g,
        (m, head, ups) => {
          const k = ups.split("/..").length - 1;
          const next = climb(k);
          return !next || next === k ? m : `${head}${"/..".repeat(next)}`;
        },
      );
    }
    // 5. `join(here, "x.mjs")` / `join(here, "fixtures", ...)`: the first part names a sibling that moved elsewhere
    if (oldDir !== newDir && (CODE.test(file) || DATA.test(file))) {
      text = text.replace(
        /\b(join|resolve)\(\s*(here|HERE|__dirname|import\.meta\.dirname|dirname\(fileURLToPath\(import\.meta\.url\)\))\s*,\s*(["'])([^"'/\\]+)\3/g,
        (m, fn, base, quote, name) => {
          const target = posix.join(oldDir, name);
          const next = oldToNew.has(target) ? oldToNew.get(target) : mapDir(target);
          if (!next) return m;
          let rel = posix.relative(newDir, next) || ".";
          if (!rel.startsWith(".")) rel = `./${rel}`;
          return `${fn}(${base}, ${quote}${rel}${quote}`;
        },
      );
    }
    // 5b. `join(root, "tools", "runway", "src", "matrix.mjs")`: a path built from separate string parts
    if (CODE.test(file)) {
      text = text.replace(/(["'])tools\1((?:\s*,\s*(["'])[^"'/\\\n]+\3)+)/g, (m, q1, rest) => {
        const parts = ["tools", ...[...rest.matchAll(/["']([^"']+)["']/g)].map((x) => x[1])];
        for (let n = parts.length; n >= 2; n--) {
          const to = oldToNew.get(parts.slice(0, n).join("/"));
          if (!to) continue;
          const tail = parts.slice(n);
          return [...to.split("/"), ...tail].map((s) => `${q1}${s}${q1}`).join(", ");
        }
        return m;
      });
    }
    // 5c. a test regex that mirrors a generated header: `Generated by tools\/scripts\/x\.mjs` -> `Generated by pnpm academorix gen x`
    if (CODE.test(file) && src.includes("enerated by tools")) {
      text = text.replace(
        /((?:G|g)enerated by |GENERATED by )tools\\\/([\w\\/.-]+?\.(?:mjs|sh|cjs|ts))/g,
        (m, lead, rest) => {
          const oldPath = `tools/${rest.replace(/\\/g, "")}`;
          const cmd = HEADER_COMMAND[oldPath] ?? cmdOf.get(oldPath);
          return cmd ? `${lead}pnpm academorix ${cmd}` : m;
        },
      );
    }
    // 6. a regex in a test that mirrors a command line: `node tools\/ci\/x\.mjs` -> the command, `tools\/ci\/x\.json` -> the new path
    if (CODE.test(file) && src.includes("tools\\/")) {
      text = text.replace(
        /(?:(node|bash)\s+)?tools\\\/((?:[\w-]+\\\/)*[\w-]+(?:\\\.[\w]+)+)/g,
        (m, interp, rest) => {
          const oldPath = `tools/${rest.replace(/\\/g, "")}`;
          const to = oldToNew.get(oldPath);
          if (!to) return m;
          const esc = (s) => s.replace(/[./]/g, "\\$&");
          const cmd = cmdOf.get(oldPath);
          if (interp && cmd) return `node ${esc(CLI_BIN)} ${cmd}`;
          return esc(to);
        },
      );
    }
    text = text.replace(/@@FROZEN_(legal-v1|legal-v22)@@/g, "tools/scripts/$1.mjs");
    text = text
      .replaceAll("GENERATED by @@FROZEN_L1@@", "GENERATED by tools/scripts/legal-v1.mjs")
      .replaceAll("GENERATED by @@FROZEN_L22@@", "GENERATED by tools/scripts/legal-v22.mjs");
    if (text !== src) {
      changed.push(file);
      if (!dry) writeFileSync(join(root, file), text);
    }
  }
  // the root package.json keeps only the standard entry points (`rootPackageScriptsAfter` of the plan)
  const rootFile = join(root, "package.json");
  const rootPkg = JSON.parse(readFileSync(rootFile, "utf8"));
  const kept = Object.entries(plan.rootPackageScriptsAfter);
  const same = JSON.stringify(Object.entries(rootPkg.scripts ?? {})) === JSON.stringify(kept);
  if (!same) {
    rootPkg.scripts = Object.fromEntries(kept);
    if (!dry) writeFileSync(rootFile, `${JSON.stringify(rootPkg, null, 2)}\n`);
    if (!changed.includes("package.json")) changed.push("package.json");
  }
  const unmatched = [];
  for (const fx of fixups) {
    const abs = join(root, fx.file);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, "utf8");
    if (text.includes(fx.to) && (fx.to.includes(fx.from) || !text.includes(fx.from))) continue; // already applied
    if (!text.includes(fx.from)) {
      // already applied is fine; neither the old nor the new text is a fixup that no longer fits
      if (!text.includes(fx.to)) unmatched.push(`${fx.file}: ${fx.note}`);
      continue;
    }
    if (!dry)
      writeFileSync(
        abs,
        fx.all ? text.replaceAll(fx.from, () => fx.to) : text.replace(fx.from, () => fx.to),
      );
    if (!changed.includes(fx.file)) changed.push(fx.file);
  }
  changed.unmatched = unmatched;
  return changed;
}

// ---- phase 4: temporary shims ------------------------------------------------------------------------

export const SHIM_MARK = "temporary shim (ACA-2841): remove after box cutover";

/** The text of a shim: a tiny exec of the moved file, so a caller outside the repo that still names the old path keeps working. */
export function shimText(oldPath, newPath) {
  const toRoot = posix.relative(posix.dirname(oldPath), ".");
  if (oldPath.endsWith(".mjs"))
    return `#!/usr/bin/env node
// ${SHIM_MARK}
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const target = join(dirname(fileURLToPath(import.meta.url)), ${JSON.stringify(`${toRoot}/${newPath}`)});
process.exit(spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1);
`;
  return `#!/usr/bin/env bash
# ${SHIM_MARK}
exec bash "$(dirname "\${BASH_SOURCE[0]}")/${toRoot}/${newPath}" "$@"
`;
}

/** Writes the shims; each replaces nothing (the old path is gone after the move). @returns {string[]} the shim paths written */
export function applyShims(root, plan) {
  const written = [];
  for (const old of shimPaths) {
    const to = plan.files[old]?.to;
    if (!to) throw new Error(`no planned target for the shim ${old}`);
    const abs = join(root, old);
    const text = shimText(old, to);
    if (existsSync(abs) && readFileSync(abs, "utf8") === text) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text, { mode: 0o755 });
    written.push(old);
  }
  return written;
}
