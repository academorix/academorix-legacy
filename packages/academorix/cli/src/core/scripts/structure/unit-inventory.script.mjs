#!/usr/bin/env node
// Academorix file contract:
// Purpose: counts what every backend service holds (files, endpoints, topics, subscriptions, cron jobs, databases,
//          migrations, tests, secrets, settings) so the unit standard's module maps start from facts.
// Boundary: reads source text only, never runs Encore and never writes into a service.
// Runtime: node
// Governing contract: .claude/worktrees/MEMBER-STANDARD.md (step 1)
//
//   node packages/academorix/cli/bin/academorix.mjs units inventory                  markdown tables to stdout
//   node packages/academorix/cli/bin/academorix.mjs units inventory --format json    the same facts as one JSON document
//   node packages/academorix/cli/bin/academorix.mjs units inventory --service platform/settings   one service, files listed
//   node packages/academorix/cli/bin/academorix.mjs units inventory --doc            the tables of apps/academorix/help/src/internal/standards/member-standard-inventory-2026-11.md
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const servicesDir = join(root, "services");

export const SKIP = new Set(["node_modules", "encore.gen", ".encore", "dist", ".turbo"]);

/** Every file under a directory, relative to it, sorted. */
export function walk(dir, base = dir, skip = SKIP) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (skip.has(name)) continue;
    const full = join(dir, name);
    let info;
    try {
      info = statSync(full);
    } catch {
      continue; // a dangling symlink names nothing to count
    }
    if (info.isDirectory()) out.push(...walk(full, base, skip));
    else out.push(relative(base, full));
  }
  return out;
}

/** Services are the folders that hold an `encore.service.ts`, one or two levels under services/. */
export function listServices() {
  const found = [];
  for (const domain of readdirSync(servicesDir).sort()) {
    const domainDir = join(servicesDir, domain);
    if (!statSync(domainDir).isDirectory() || SKIP.has(domain)) continue;
    for (const name of readdirSync(domainDir).sort()) {
      const dir = join(domainDir, name);
      if (statSync(dir).isDirectory() && readdirSync(dir).includes("encore.service.ts")) {
        found.push({ key: `${domain}/${name}`, domain, name, dir });
      }
    }
  }
  return found;
}

const isTest = (file) => /\.(test|spec)\.[cm]?[tj]sx?$/.test(file);
const isSource = (file) => /\.[cm]?tsx?$/.test(file) && !file.endsWith(".d.ts");

/** The literal that follows `key:` inside one api({...}) options object. */
function option(body, key) {
  const match = body.match(
    new RegExp(`\\b${key}\\s*:\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`]*)\`|(true|false))`),
  );
  return match ? (match[1] ?? match[2] ?? match[3] ?? match[4]) : undefined;
}

/** The text between the brace at `open` and its match, skipping braces inside strings and template literals. */
function braceBody(text, open) {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** Facts of one service, from its source text. */
export function inspect(service) {
  const files = walk(service.dir);
  const sources = files.filter(isSource);
  const endpoints = [];
  const topics = [];
  const subscriptions = [];
  const crons = [];
  const databases = [];
  const secrets = [];
  const settings = new Set();
  const apiFiles = new Set();
  const imports = new Set();
  const crossImports = [];
  const clients = new Set();

  for (const file of sources) {
    const text = readFileSync(join(service.dir, file), "utf8");
    for (const m of text.matchAll(
      /\b(?:import|export)(\s+type)?\s+[\s\S]*?\s+from\s+"(\.[^"]*)"/g,
    )) {
      const target = relative(servicesDir, resolve(service.dir, dirname(file), m[2])).split("/");
      if (
        target[0] === ".." ||
        target.length < 3 ||
        target[0] === "lib" ||
        `${target[0]}/${target[1]}` === service.key
      )
        continue;
      crossImports.push({
        target: target.slice(0, 3).join("/"),
        name: target[2],
        test: isTest(file),
        typeOnly: Boolean(m[1]),
      });
    }
    if (isTest(file)) continue;
    for (const m of text.matchAll(
      /(?:export\s+)?(?:const|let)\s+(\w+)\s*=\s*api(?:\.(?:raw|streamIn|streamOut|streamInOut))?\s*(?:<[^(]*>)?\s*\((?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*\{/g,
    )) {
      apiFiles.add(file);
      const body = braceBody(text, m.index + m[0].length - 1);
      endpoints.push({
        name: m[1],
        file,
        method: option(body, "method") ?? "",
        path: option(body, "path") ?? "",
        expose: option(body, "expose") ?? "false",
        auth: option(body, "auth") ?? "false",
      });
    }
    for (const m of text.matchAll(/from\s+"(\.[^"]*)"/g)) {
      const target = relative(servicesDir, resolve(service.dir, dirname(file), m[1])).split("/");
      if (
        target[0] !== ".." &&
        target.length >= 2 &&
        `${target[0]}/${target[1]}` !== service.key &&
        target[0] !== "lib"
      ) {
        imports.add(`${target[0]}/${target[1]}`);
      }
    }
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"~encore\/clients"/g)) {
      for (const name of m[1].split(","))
        if (name.trim()) clients.add(name.trim().split(/\s+as\s+/)[0]);
    }
    for (const m of text.matchAll(/new\s+Topic\s*<[^(]*>\s*\(\s*"([^"]+)"/g))
      topics.push({ name: m[1], file });
    for (const m of text.matchAll(/new\s+Subscription\s*\(\s*([\w.]+)\s*,\s*"([^"]+)"/g)) {
      subscriptions.push({ name: m[2], topic: m[1], file });
    }
    for (const m of text.matchAll(/new\s+CronJob\s*\(\s*"([^"]+)"/g))
      crons.push({ name: m[1], file });
    for (const m of text.matchAll(/new\s+SQLDatabase\s*\(\s*"([^"]+)"/g))
      databases.push({ name: m[1], file });
    for (const m of text.matchAll(/\bsecret\s*\(\s*"([^"]+)"\s*\)/g))
      secrets.push({ name: m[1], file });
    for (const m of text.matchAll(/["'`]([a-z][a-z0-9]*(?:\.[a-z][a-zA-Z0-9]*){1,6})["'`]/g)) {
      if (/definitions?|settings/.test(file)) settings.add(m[1]);
    }
  }

  const migrations = files.filter((f) => /(^|\/)migrations\/[^/]+\.sql$/.test(f));
  const tests = files.filter(isTest);
  const rootFiles = files.filter((f) => !f.includes("/"));
  const folders = [...new Set(files.filter((f) => f.includes("/")).map((f) => f.split("/")[0]))];
  const nonTs = files.filter((f) => !isSource(f) && !/(^|\/)migrations\/[^/]+\.sql$/.test(f));

  const stems = new Map();
  for (const file of sources) {
    if (file.includes("/") || file === "encore.service.ts") continue;
    const base = file
      .replace(/\.test\.[cm]?tsx?$/, "")
      .replace(/\.[cm]?tsx?$/, "")
      .replace(/^api-/, "");
    const stem = base.split("-")[0];
    stems.set(stem, (stems.get(stem) ?? 0) + 1);
  }
  const pathGroups = new Map();
  for (const e of endpoints) {
    const segs = e.path.split("/").filter((x) => x && !x.startsWith(":") && !x.startsWith("*"));
    const key = `/${segs.slice(0, 2).join("/")}`;
    pathGroups.set(key, (pathGroups.get(key) ?? 0) + 1);
  }
  const top = (map) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  return {
    key: service.key,
    stems: top(stems),
    pathGroups: top(pathGroups),
    imports: [...imports].sort(),
    crossImports,
    clients: [...clients].sort(),
    files: files.length,
    sourceFiles: sources.length - tests.filter(isSource).length,
    rootFiles: rootFiles.length,
    folders,
    tests: tests.length,
    testsOutsideTestsFolder: tests.filter((f) => !/(^|\/)__tests__\//.test(f)).length,
    migrations: migrations.length,
    endpoints,
    topics,
    subscriptions,
    crons,
    databases,
    secrets,
    settingKeys: settings.size,
    apiFiles: [...apiFiles],
    docs: ["README.md", "AGENTS.md", "CHANGELOG.md"].filter((f) => rootFiles.includes(f)),
    hasServiceKit:
      rootFiles.includes("service.config.ts") || files.some((f) => f.startsWith("src/config/")),
    nonTs,
    fileList: files,
  };
}

/** The whole inventory. */
export function inventory() {
  return listServices().map((s) => inspect(s));
}

function markdown(rows) {
  const total = (k) => rows.reduce((n, r) => n + (Array.isArray(r[k]) ? r[k].length : r[k]), 0);
  const lines = [];
  lines.push(
    "| Service | Files | Source | At root | Tests | Tests outside `__tests__` | Migrations | Endpoints | Topics | Subs | Crons | DBs | Secrets | Docs |",
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|");
  for (const r of rows) {
    lines.push(
      `| ${r.key} | ${r.files} | ${r.sourceFiles} | ${r.rootFiles} | ${r.tests} | ${r.testsOutsideTestsFolder} | ${r.migrations} | ${r.endpoints.length} | ${r.topics.length} | ${r.subscriptions.length} | ${r.crons.length} | ${r.databases.length} | ${r.secrets.length} | ${r.docs.length}/3 |`,
    );
  }
  lines.push(
    `| **Total (${rows.length})** | ${total("files")} | ${total("sourceFiles")} | ${total("rootFiles")} | ${total("tests")} | ${total("testsOutsideTestsFolder")} | ${total("migrations")} | ${total("endpoints")} | ${total("topics")} | ${total("subscriptions")} | ${total("crons")} | ${total("databases")} | ${total("secrets")} | |`,
  );
  return lines.join("\n");
}

/** The inventory document of apps/academorix/help/src/internal/standards/member-standard-inventory-2026-11.md, tables only (prose is written by hand around it). */
export function document(rows) {
  const out = [];
  const byDomain = new Map();
  for (const r of rows)
    byDomain.set(r.key.split("/")[0], [...(byDomain.get(r.key.split("/")[0]) ?? []), r]);
  out.push("## Totals and per service", "", markdown(rows), "");
  out.push("## Wave order from the facts", "");
  out.push(
    "A service that no other service imports from or calls is a leaf. `Imports` are relative imports into another service's folder (a coupling that moves with the folder); `Calls` are `~encore/clients` names (the wire, which does not change).",
    "",
  );
  out.push("| Service | Imports other services' files | Calls (Encore clients) |", "|---|---|---|");
  const importedBy = new Map();
  for (const r of rows)
    for (const i of r.imports) importedBy.set(i, [...(importedBy.get(i) ?? []), r.key]);
  for (const r of rows)
    out.push(`| ${r.key} | ${r.imports.join(", ") || "-"} | ${r.clients.join(", ") || "-"} |`);
  out.push(
    "",
    `Imported by another service's files: ${[...importedBy].map(([k, v]) => `${k} (${v.length})`).join(", ") || "none"}.`,
    "",
  );
  const cross = rows.flatMap((r) => r.crossImports);
  const kind = (c) =>
    c.test
      ? "test support (test files importing another service's files)"
      : c.name === "events"
        ? "events (Pub/Sub topics)"
        : /settings/.test(c.name)
          ? "settings definitions"
          : /wire/.test(c.name)
            ? "wire types"
            : "other source";
  const kinds = new Map();
  for (const c of cross) kinds.set(kind(c), [...(kinds.get(kind(c)) ?? []), c]);
  out.push("## Cross-service imports (what a move must rewrite)", "");
  out.push(
    `${cross.length} import or re-export statements reach into another service's folder (${cross.filter((c) => c.typeOnly).length} are type-only), naming ${new Set(cross.map((c) => c.target)).size} distinct files. They are the de facto surface of each service today; after the move they go through \`src/contracts/\`.`,
    "",
  );
  out.push("| Kind | Statements | Distinct files |", "|---|---:|---:|");
  for (const [k, v] of [...kinds].sort((a, b) => b[1].length - a[1].length))
    out.push(`| ${k} | ${v.length} | ${new Set(v.map((c) => c.target)).size} |`);
  out.push("", "Source (non-test) targets other than events:", "");
  const other = new Map();
  for (const c of cross.filter((x) => !x.test && x.name !== "events"))
    other.set(c.target, (other.get(c.target) ?? 0) + 1);
  out.push(
    [...other]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k, n]) => `${k} (${n})`)
      .join(", "),
    "",
  );
  out.push("## What each service holds", "");
  for (const r of rows) {
    out.push(`### ${r.key}`, "");
    out.push(
      `- Files ${r.files}, source ${r.sourceFiles}, at the root ${r.rootFiles}; folders: ${r.folders.join(", ") || "none"}; migrations ${r.migrations}.`,
    );
    out.push(
      `- Endpoints ${r.endpoints.length} in ${r.apiFiles.length} files (${r.apiFiles.join(", ") || "none"}).`,
    );
    out.push(`- Topics: ${r.topics.map((t) => t.name).join(", ") || "none"}.`);
    out.push(`- Subscriptions: ${r.subscriptions.map((t) => t.name).join(", ") || "none"}.`);
    out.push(`- Cron jobs: ${r.crons.map((t) => t.name).join(", ") || "none"}.`);
    out.push(
      `- Databases: ${r.databases.map((t) => t.name).join(", ") || "none"}. Secrets (names only): ${[...new Set(r.secrets.map((t) => t.name))].join(", ") || "none"}.`,
    );
    out.push(
      `- Candidate modules by file stem (heuristic, files incl. tests): ${
        r.stems
          .filter(([, n]) => n >= 2)
          .slice(0, 12)
          .map(([k, n]) => `${k} (${n})`)
          .join(", ") || "none"
      }; single files: ${r.stems.filter(([, n]) => n < 2).length}.`,
    );
    out.push(
      `- Endpoint path groups: ${
        r.pathGroups
          .slice(0, 10)
          .map(([k, n]) => `${k} (${n})`)
          .join(", ") || "none"
      }.`,
      "",
    );
  }
  return out.join("\n");
}

const args = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  const one = args.includes("--service") ? args[args.indexOf("--service") + 1] : undefined;
  let rows = inventory();
  if (one) rows = rows.filter((r) => r.key === one);
  if (args.includes("--doc")) {
    process.stdout.write(`${document(rows)}\n`);
  } else if (args.includes("--format") && args[args.indexOf("--format") + 1] === "json") {
    process.stdout.write(
      `${JSON.stringify(
        rows.map(({ fileList, ...r }) => (one ? { ...r, fileList } : r)),
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(`${markdown(rows)}\n`);
    if (one) process.stdout.write(`\n${rows[0].fileList.join("\n")}\n`);
  }
}
