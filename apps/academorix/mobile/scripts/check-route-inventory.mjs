#!/usr/bin/env node
/**
 * Route inventory (spec 050, task 1.1). Walks `app/`, collects the `@academorix/api/react` hooks each
 * route uses (following `@/` imports up to three levels), maps it to a module flag via
 * `src/functions/route-modules.function.ts`, and writes `apps/academorix/help/src/internal/specs/050-mobile-e2e/inventory.generated.md`.
 * `--check` exits 1 when the committed file differs.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(
  root,
  "../../../apps/academorix/docs/src/internal/specs/050-mobile-e2e/inventory.generated.md",
);
/*
 * A hook is a write when the api package builds it on a mutation (`useMutation`,
 * `useEndpointMutation`, a generated `use…Mutation`, or a local helper that does), and a read when
 * it builds on a query. Read from the package source, so `useIssueWalletPass` or `useDecideGoal`
 * lands under writes and `useConnectorGrants` under reads whatever its verb. A hook the source
 * does not settle falls back to the verb list below.
 */
const VERB_MUTATION =
  /^use(Save|Create|Update|Delete|Cancel|Submit|Send|Mark|Set|Add|Remove|Request|Accept|Reject|Approve|Chase|Pay|Sign|Switch|Register|Revoke|Resend|Verify|Confirm|Upload|Apply|Archive|Join|Leave|Invite|Refund|Retry|Dismiss|Connect|Disconnect|Link|Unlink|Report|Appeal|Start|(?:Issue|Buy|Record|Book|Void|Withdraw|Extend|Decline|Postpone|Edit|Hide|Complete|Reset|Publish|Post|React|Assign|Claim)(?![a-z]))/;

const apiSrc = join(root, "../../../packages/academorix/api/src/core");
const hookKinds = (() => {
  const files = ["react", "generated/hooks"]
    .map((d) => join(apiSrc, d))
    .filter(existsSync)
    .flatMap((d) => readdirSync(d).map((n) => join(d, n)))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  const alias = new Map();
  const defs = new Map();
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(use\w+)\s+as\s+(use\w+)/g)) alias.set(m[2], m[1]);
    const starts = [...src.matchAll(/^(?:export\s+)?(?:const|function)\s+(use[A-Z]\w*)/gm)];
    starts.forEach((m, i) => {
      const body = src.slice(m.index + m[0].length, starts[i + 1]?.index ?? src.length);
      defs.set(m[1], {
        mutation: /\buse(?:Endpoint)?Mutation\s*[<(]/.test(body),
        query:
          /\buse(?:Endpoint|Suspense)?(?:Infinite)?Query\s*[<(]|\buseQueries\s*[<(]|\buseEndpointInfiniteQuery\s*[<(]/.test(
            body,
          ),
        calls: [...new Set([...body.matchAll(/\b(use[A-Z]\w*)\s*[<(]/g)].map((c) => c[1]))],
      });
    });
  }
  const memo = new Map();
  const kind = (name, stack = new Set()) => {
    if (memo.has(name)) return memo.get(name);
    if (stack.has(name)) return null;
    stack.add(name);
    let k = null;
    if (alias.has(name) && !defs.has(name)) k = kind(alias.get(name), stack);
    else if (name.endsWith("Mutation")) k = "write";
    else if (defs.has(name)) {
      const d = defs.get(name);
      if (d.mutation !== d.query) k = d.mutation ? "write" : "read";
      else if (!d.mutation) {
        const ks = new Set(d.calls.filter((c) => c !== name).map((c) => kind(c, stack)));
        ks.delete(null);
        if (ks.size === 1) k = [...ks][0];
      }
    }
    stack.delete(name);
    memo.set(name, k);
    return k;
  };
  return kind;
})();
const isMutation = (hook) => {
  const k = hookKinds(hook);
  return k ? k === "write" : VERB_MUTATION.test(hook);
};

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const resolveImport = (spec) => {
  const base = join(root, spec.slice(2));
  return [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find(
    existsSync,
  );
};

function hooksOf(file, depth, seen) {
  if (seen.has(file)) return [];
  seen.add(file);
  const src = readFileSync(file, "utf8");
  const found = [];
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@academorix\/api\/react"/g))
    for (const n of m[1].split(",")) {
      const name = n.trim().split(/\s+as\s+/)[0];
      if (/^use[A-Z]/.test(name)) found.push(name);
    }
  if (depth < 3)
    for (const m of src.matchAll(/from\s*"(@\/src\/components\/[^"]+)"/g)) {
      const f = resolveImport(m[1]);
      if (f) found.push(...hooksOf(f, depth + 1, seen));
    }
  return found;
}

const modules = [
  ...readFileSync(join(root, "src", "functions", "route-modules.function.ts"), "utf8").matchAll(
    /\["(\/[^"]*)",\s*"(\w+)"\]/g,
  ),
].map((m) => [m[1], m[2]]);
const moduleFor = (path) =>
  modules.find(([p]) => path === p || path.startsWith(`${p}/`))?.[1] ?? "—";

const appDir = join(root, "src", "app");
/** Development-only routes (in no navigation list, redirected away in release builds): not part of the inventory or the tours. */
const DEV_ONLY_ROUTES = new Set(["kit.tsx"]);
const rows = walk(appDir)
  .filter(
    (f) =>
      /\.tsx?$/.test(f) &&
      !/(^|\/)(_layout|\+[^/]*)\.tsx?$/.test(f) &&
      !/\.test\.tsx?$/.test(f) &&
      !DEV_ONLY_ROUTES.has(relative(appDir, f)),
  )
  .map((f) => {
    const segs = relative(appDir, f)
      .replace(/\.tsx?$/, "")
      .split("/")
      .filter((s) => !/^\(.*\)$/.test(s));
    if (segs.at(-1) === "index") segs.pop();
    const path = `/${segs.join("/")}`;
    const hooks = [...new Set(hooksOf(f, 0, new Set()))].sort();
    const strip = (h) => h.replace(/^use/, "");
    return `| \`${path}\` | ${
      hooks
        .filter((h) => !isMutation(h))
        .map(strip)
        .join(", ") || "—"
    } | ${moduleFor(path)} | ${
      hooks
        .filter((h) => isMutation(h))
        .map(strip)
        .join(", ") || "—"
    } |`;
  })
  .sort();

const text = `<!-- generated by apps/academorix/mobile/scripts/check-route-inventory.mjs; do not edit -->
# Mobile route inventory

${rows.length} routes.

| Route | Data (read hooks) | Module flag | Writes (mutation hooks) |
| --- | --- | --- | --- |
${rows.join("\n")}
`;

if (process.argv.includes("--check")) {
  const have = existsSync(out) ? readFileSync(out, "utf8") : "";
  if (have !== text) {
    const a = new Set(have.split("\n"));
    const b = new Set(text.split("\n"));
    const diff = [
      ...[...b].filter((l) => !a.has(l)).map((l) => `+ ${l}`),
      ...[...a].filter((l) => !b.has(l)).map((l) => `- ${l}`),
    ];
    console.error(
      `route inventory is stale; run \`pnpm --filter @academorix/mobile inventory\`\n${diff.slice(0, 20).join("\n")}`,
    );
    process.exit(1);
  }
  console.log(`route inventory up to date (${rows.length} routes)`);
} else {
  writeFileSync(out, text);
  console.log(`wrote ${rows.length} routes`);
}
