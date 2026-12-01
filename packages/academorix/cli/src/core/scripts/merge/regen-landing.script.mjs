#!/usr/bin/env node
/*
 * `pnpm academorix gen landing`: regenerate every generated file a landing must not merge by hand, run the
 * check each generator already has, and print which files changed.
 *
 * Why: a branch that lands gets its generated files (the API client, the contract and hooks, the
 * endpoint inventory, the action / event / measure catalogues, the id types, the guide manifest, the
 * i18n coverage manifest ...) out of date the moment another lane's change lands first. Merging them
 * by hand is how a stale or half-merged generated file reaches the base. So after a merge: run this,
 * review the printed list of changed files, commit them as "chore: regenerate for landing".
 *
 *   pnpm academorix gen landing                    write every generated file, then check it
 *   pnpm academorix gen landing --check-only       do not write: only run the checks (what CI would say)
 *   pnpm academorix gen landing --list             print the generators and the commands, run nothing
 *   pnpm academorix gen landing --only ids,i18n    just these generators (names from --list)
 *   pnpm academorix gen landing --skip client      all but these
 *   pnpm academorix gen landing --include theming  also the off-by-default generators (theme files: HIGH RISK)
 *   pnpm academorix gen landing --no-install       skip the lockfile check
 *   pnpm academorix gen landing --offline          the lockfile check runs `pnpm install --offline`
 *   pnpm academorix gen landing --no-heavy-wrap    do not run heavy generators through `box-heavy`
 *   pnpm academorix gen landing --json             machine-readable report on stdout
 *
 * It never edits the lockfile: the first step is `pnpm install --frozen-lockfile`, which only
 * verifies it. A stale lockfile is reported; fix it on the landing branch with a plain `pnpm install`.
 * It never commits, never pushes, never runs CI, needs no secret. Generators that need a tool that is
 * not installed (the Encore CLI) are reported as skipped, not failed. Exit code: 1 when a check
 * fails or the lockfile is stale, else 0.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "../../../../../../..");

/**
 * The generators, in dependency order (a later one reads what an earlier one wrote). `regen` writes,
 * `check` verifies; both are `[command, ...args]` run from the repository root. `heavy`: run through
 * `box-heavy` on the build box. `needs`: a binary that must be on the PATH, else the generator is
 * skipped. `optIn`: only with `--include <name>`. `writes`: what it owns, for the docs and the tests.
 */
export const GENERATORS = [
  {
    name: "ids",
    what: "public id types (domain generated/id-types.ts)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs"],
    check: ["node", "packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs", "--check"],
    writes: ["packages/academorix/domain/src/core/generated/id-types.ts"],
  },
  {
    name: "client",
    what: "the typed Encore client (api generated/encore-client.ts and its per-service encore/ files)",
    regen: ["node", "services/scripts/gen-client.mjs"],
    check: ["node", "services/scripts/gen-client.mjs", "--check"],
    heavy: true,
    needs: "encore",
    writes: [
      "packages/academorix/api/src/core/generated/encore-client.ts",
      "packages/academorix/api/src/core/generated/encore",
    ],
  },
  {
    name: "contract",
    what: "the fixture client and fixtures (api generated/)",
    regen: ["pnpm", "--filter", "@academorix/api", "gen:contract"],
    check: ["pnpm", "--filter", "@academorix/api", "gen:contract:check"],
    heavy: true,
    writes: ["packages/academorix/api/src/core/generated"],
  },
  {
    name: "hooks",
    what: "the generated React hooks (api generated/hooks)",
    regen: ["pnpm", "--filter", "@academorix/api", "gen:hooks"],
    check: ["pnpm", "--filter", "@academorix/api", "gen:hooks:check"],
    heavy: true,
    writes: ["packages/academorix/api/src/core/generated/hooks"],
  },
  {
    name: "settings",
    what: "the settings keys (api generated/settings.ts)",
    regen: ["pnpm", "--filter", "@academorix/backend", "settings:gen"],
    check: ["pnpm", "--filter", "@academorix/backend", "settings:gen:check"],
    writes: ["packages/academorix/api/src/core/generated/settings.ts"],
  },
  {
    name: "inventory",
    what: "the endpoint inventory (apps/academorix/journeys/src/__tests__/api/inventory.json)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs"],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
      "--check",
    ],
    heavy: true,
    writes: ["apps/academorix/journeys/src/__tests__/api/inventory.json"],
  },
  {
    name: "actions",
    what: "the action catalogue (apps/academorix/help/src/internal/api/actions.json and the permission risk table)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs"],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs",
      "--check",
    ],
    writes: ["apps/academorix/help/src/internal/api/actions.json"],
  },
  {
    name: "events",
    what: "the event catalogue (apps/academorix/help/src/internal/api/events.json, backend-events.md)",
    regen: [
      "node",
      "packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs",
    ],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs",
      "--check",
    ],
    writes: [
      "apps/academorix/help/src/internal/api/events.json",
      "apps/academorix/help/src/internal/standards/backend-events.md",
    ],
  },
  {
    name: "measures",
    what: "the measures file (apps/academorix/help/src/internal/api/measures.json)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/gen/measure.script.mjs"],
    check: ["node", "packages/academorix/cli/src/core/scripts/gen/measure.script.mjs", "--check"],
    writes: ["apps/academorix/help/src/internal/api/measures.json"],
  },
  {
    name: "addons",
    what: "the add-on facts (apps/academorix/help/src/internal/api/addons.json)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/gen/addon-facts.script.mjs"],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/gen/addon-facts.script.mjs",
      "--check",
    ],
    writes: ["apps/academorix/help/src/internal/api/addons.json"],
  },
  {
    name: "privacy",
    what: "the field classes (apps/academorix/help/src/internal/privacy/field-classes.json)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs"],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs",
      "--check",
    ],
    writes: ["apps/academorix/help/src/internal/privacy/field-classes.json"],
  },
  {
    name: "guides",
    what: "the guide anchor manifest (domain generated/guide-manifest.ts)",
    regen: ["node", "packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs"],
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs",
      "--check",
    ],
    writes: ["packages/academorix/domain/src/core/generated/guide-manifest.ts"],
  },
  {
    name: "i18n",
    what: "the i18n coverage manifest (locales/oversight-coverage.json), then the catalogue checks",
    regen: ["pnpm", "--filter", "@academorix/i18n", "oversight:coverage"],
    check: ["pnpm", "--filter", "@academorix/i18n", "check"],
    writes: ["packages/figentra/i18n/assets/lang/oversight-coverage.json"],
  },
  {
    name: "help",
    what: "the help corpus (services academorix/assistant generated/help-corpus.ts)",
    regen: ["pnpm", "--filter", "@academorix/backend", "help-corpus:gen"],
    check: ["pnpm", "--filter", "@academorix/backend", "help-corpus:gen", "--check"],
    writes: ["services/academorix/insights/assistant/src/modules/assistant/generated/help-corpus.ts"],
  },
  {
    name: "oversight",
    what: "the Oversight API spec (apps/academorix/help/src/internal/specs/oversight-api.openapi.json)",
    regen: ["pnpm", "--filter", "@academorix/oversight-api", "gen:spec"],
    check: ["pnpm", "--filter", "@academorix/oversight-api", "gen:spec:check"],
    writes: [
      "apps/academorix/help/src/internal/specs/oversight-api.openapi.json",
      "apps/academorix/help/src/internal/specs/oversight-api.md",
    ],
  },
  {
    name: "mobile",
    what: "the phone app route and tour inventory (apps/academorix/help/src/internal/specs/050-mobile-e2e/inventory.generated.md)",
    regen: ["pnpm", "--filter", "@academorix/mobile", "inventory"],
    check: [
      "sh",
      "-c",
      "node apps/academorix/mobile/scripts/check-route-inventory.mjs --check && node apps/academorix/mobile/scripts/maestro-tours.mjs --check",
    ],
    writes: ["apps/academorix/help/src/internal/specs/050-mobile-e2e/inventory.generated.md"],
  },
  {
    name: "theming",
    what: "the generated theme CSS (theming css/theme.css, native.css, roles.css): HIGH RISK, off by default",
    regen: ["pnpm", "--filter", "@academorix/theming", "build:tokens"],
    check: ["pnpm", "--filter", "@academorix/theming", "test"],
    optIn: true,
    writes: [
      "packages/figentra/theming/assets/css/theme.css",
      "packages/figentra/theming/assets/css/native.css",
      "packages/figentra/theming/assets/css/roles.css",
    ],
  },
];

/** Checks that are not generators but guard a landing: run after the generators, never write. */
export const LANDING_CHECKS = [
  {
    name: "migrations",
    what: "migration numbers are unique per service (the PR 904 gate)",
    check: [
      "node",
      "packages/academorix/cli/src/core/scripts/check/check-migration-numbers.script.mjs",
    ],
  },
];

export function parseArgs(argv) {
  const opts = {
    checkOnly: false,
    list: false,
    only: null,
    skip: [],
    include: [],
    install: true,
    offline: false,
    heavyWrap: true,
    json: false,
    unknown: [],
  };
  const csv = (v) =>
    String(v ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.split("=", 2);
    const value = () => (inline !== undefined ? inline : argv[++i]);
    if (flag === "--check-only") opts.checkOnly = true;
    else if (flag === "--list") opts.list = true;
    else if (flag === "--only") opts.only = csv(value());
    else if (flag === "--skip") opts.skip.push(...csv(value()));
    else if (flag === "--include") opts.include.push(...csv(value()));
    else if (flag === "--no-install") opts.install = false;
    else if (flag === "--offline") opts.offline = true;
    else if (flag === "--no-heavy-wrap") opts.heavyWrap = false;
    else if (flag === "--json") opts.json = true;
    else opts.unknown.push(a);
  }
  return opts;
}

/** The generators a run covers, in registry order; names that match nothing come back as `unknown`. */
export function selectGenerators(opts, registry = GENERATORS) {
  const names = new Set(registry.map((g) => g.name));
  const unknown = [...(opts.only ?? []), ...opts.skip, ...opts.include].filter(
    (n) => !names.has(n),
  );
  const picked = registry.filter((g) => {
    if (opts.only) return opts.only.includes(g.name);
    if (g.optIn && !opts.include.includes(g.name)) return false;
    return !opts.skip.includes(g.name);
  });
  return { picked, unknown };
}

/** A fingerprint of the working tree's changes: path -> "<status>:<content hash>" for every changed path. */
export function snapshotTree({ run = defaultRun, root = ROOT, read = readFileSync } = {}) {
  const r = run(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all"], { root });
  const map = new Map();
  const entries = String(r.stdout ?? "")
    .split("\0")
    .filter(Boolean);
  for (let i = 0; i < entries.length; i++) {
    const status = entries[i].slice(0, 2);
    const path = entries[i].slice(3);
    if (status[0] === "R" || status[0] === "C") i++; // the next entry is the rename's source
    let hash = "gone";
    try {
      hash = createHash("sha1")
        .update(read(join(root, path)))
        .digest("hex")
        .slice(0, 12);
    } catch {
      /* deleted or a directory: the status alone says it */
    }
    map.set(path, `${status.trim()}:${hash}`);
  }
  return map;
}

/** The paths whose state differs between two snapshots (added, changed, or back to clean), sorted. */
export function diffSnapshots(before, after) {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((p) => before.get(p) !== after.get(p)).sort();
}

function defaultRun(cmd, { root = ROOT } = {}) {
  const [bin, ...args] = cmd;
  const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return {
    status: r.status ?? (r.error ? 127 : 1),
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? (r.error ? String(r.error.message) : ""),
  };
}

export function onPath(bin, { env = process.env, exists = existsSync } = {}) {
  return String(env.PATH ?? "")
    .split(":")
    .filter(Boolean)
    .some((dir) => exists(join(dir, bin)));
}

/** The command a step runs: wrapped in `box-heavy --` when the generator is heavy and the box has it. */
export function commandFor(cmd, generator, { heavyWrap, haveBoxHeavy }) {
  return generator?.heavy && heavyWrap && haveBoxHeavy ? ["box-heavy", "--", ...cmd] : cmd;
}

const tail = (text, n = 12) =>
  String(text ?? "")
    .trimEnd()
    .split("\n")
    .slice(-n)
    .join("\n");

/**
 * Runs the plan with injected effects (so a test needs no repository): the lockfile check, then for
 * each generator its write and its check, then the landing checks. Returns the report.
 */
export function runPlan(
  opts,
  { run = defaultRun, snapshot = snapshotTree, have = onPath, log = () => {} } = {},
) {
  const { picked } = selectGenerators(opts);
  const haveBoxHeavy = have("box-heavy");
  const exec = (cmd, generator) =>
    run(commandFor(cmd, generator, { heavyWrap: opts.heavyWrap, haveBoxHeavy }));
  const report = { lockfile: null, generators: [], landingChecks: [], changed: [], ok: true };

  if (opts.install) {
    const cmd = ["pnpm", "install", "--frozen-lockfile", ...(opts.offline ? ["--offline"] : [])];
    log(`lockfile: ${cmd.join(" ")}`);
    const r = exec(cmd, null);
    report.lockfile = {
      ok: r.status === 0,
      note:
        r.status === 0
          ? "the lockfile matches every package.json"
          : "the lockfile is stale: run a plain `pnpm install` on the landing branch and commit pnpm-lock.yaml (this tool never edits it)\n" +
            tail(r.stderr || r.stdout),
    };
    if (!report.lockfile.ok) report.ok = false;
  }

  const start = snapshot();
  let last = start;
  for (const g of picked) {
    const entry = { name: g.name, what: g.what, status: "ok", changed: [], note: "" };
    if (g.needs && !have(g.needs)) {
      entry.status = "skipped";
      entry.note = `\`${g.needs}\` is not installed here: run this generator where it is`;
      report.generators.push(entry);
      continue;
    }
    if (!opts.checkOnly) {
      log(`regenerate ${g.name}`);
      const w = exec(g.regen, g);
      if (w.status !== 0) {
        entry.status = "failed";
        entry.note = `the generator failed (${g.regen.join(" ")}):\n${tail(w.stderr || w.stdout)}`;
        report.ok = false;
      }
      const now = snapshot();
      entry.changed = diffSnapshots(last, now);
      last = now;
    }
    if (entry.status === "ok") {
      log(`check ${g.name}`);
      const c = exec(g.check, g);
      if (c.status !== 0) {
        entry.status = "failed";
        entry.note = `the check failed (${g.check.join(" ")}):\n${tail(c.stderr || c.stdout)}`;
        report.ok = false;
      }
    }
    report.generators.push(entry);
  }

  for (const c of LANDING_CHECKS) {
    log(`check ${c.name}`);
    const r = exec(c.check, null);
    const entry = {
      name: c.name,
      what: c.what,
      status: r.status === 0 ? "ok" : "failed",
      note: r.status === 0 ? "" : tail(r.stderr || r.stdout),
    };
    if (entry.status === "failed") report.ok = false;
    report.landingChecks.push(entry);
  }

  report.changed = diffSnapshots(start, last);
  return report;
}

export function formatReport(report, opts = {}) {
  const out = [];
  const mark = { ok: "ok     ", skipped: "skipped", failed: "FAILED " };
  if (report.lockfile)
    out.push(`${report.lockfile.ok ? "ok     " : "FAILED "} lockfile  ${report.lockfile.note}`);
  for (const g of report.generators) {
    out.push(`${mark[g.status]} ${g.name.padEnd(10)} ${g.what}`);
    if (g.note) out.push(...g.note.split("\n").map((l) => `           ${l}`));
    for (const f of g.changed) out.push(`           changed: ${f}`);
  }
  for (const c of report.landingChecks) {
    out.push(`${mark[c.status]} ${c.name.padEnd(10)} ${c.what}`);
    if (c.note) out.push(...c.note.split("\n").map((l) => `           ${l}`));
  }
  out.push("");
  if (opts.checkOnly) out.push("Check only: nothing was written.");
  else if (report.changed.length)
    out.push(
      `${report.changed.length} file(s) changed by regeneration:`,
      ...report.changed.map((f) => `  ${f}`),
      "Review them, then commit by path as `chore: regenerate for landing`.",
    );
  else out.push("No generated file changed: every one is already current.");
  out.push(report.ok ? "regen:landing: ok" : "regen:landing: FAILED (see above)");
  return out.join("\n");
}

export function formatList(registry = GENERATORS) {
  const rows = registry.map(
    (g) =>
      `${g.name.padEnd(10)} ${g.what}${g.optIn ? "  [--include]" : ""}${g.heavy ? "  [heavy]" : ""}${g.needs ? `  [needs ${g.needs}]` : ""}\n           write: ${g.regen.join(" ")}\n           check: ${g.check.join(" ")}`,
  );
  const checks = LANDING_CHECKS.map(
    (c) => `${c.name.padEnd(10)} ${c.what}\n           check: ${c.check.join(" ")}`,
  );
  return [
    "generators (in order):",
    ...rows,
    "",
    "landing checks (after the generators):",
    ...checks,
  ].join("\n");
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.unknown.length) {
    console.error(
      `regen:landing: unknown argument(s): ${opts.unknown.join(" ")} (see the header of this file)`,
    );
    return 2;
  }
  const { unknown } = selectGenerators(opts);
  if (unknown.length) {
    console.error(`regen:landing: no generator named ${unknown.join(", ")} (try --list)`);
    return 2;
  }
  if (opts.list) {
    console.log(formatList());
    return 0;
  }
  const report = runPlan(opts, { log: opts.json ? () => {} : (m) => console.log(`... ${m}`) });
  console.log(opts.json ? JSON.stringify(report, null, 2) : formatReport(report, opts));
  return report.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(main());
}
