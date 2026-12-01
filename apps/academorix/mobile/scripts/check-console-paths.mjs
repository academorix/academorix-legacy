#!/usr/bin/env node
/**
 * Spec 054 D12: every `CONSOLE_PATHS` entry in `src/functions/console-url.function.ts` must resolve to a route in
 * `apps/academorix/console/src/app/router.tsx`, so a console route move can't break "Open in console" silently.
 * Route paths are joined through `children`; a `:param` segment matches any `:param`. The query
 * part of a target is not checked (the console page owns it). Exits 1 on any miss.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");
const root = fileURLToPath(new URL("..", import.meta.url));
const routerFile = fileURLToPath(new URL("../../console/src/app/router.tsx", import.meta.url));

const map = readFileSync(`${root}src/functions/console-url.function.ts`, "utf8").match(
  /CONSOLE_PATHS[^=]*=\s*\{([^}]*)\}/,
);
if (!map) {
  console.error(
    "check-console-paths: CONSOLE_PATHS not found in src/functions/console-url.function.ts",
  );
  process.exit(1);
}
const targets = [...map[1].matchAll(/(\w+):\s*"([^"]+)"/g)].map(([, kind, path]) => ({
  kind,
  path,
}));

const source = ts.createSourceFile(
  routerFile,
  readFileSync(routerFile, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const routes = new Set();
const prop = (obj, name) =>
  obj.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === name)?.initializer;

function visit(node, prefix) {
  if (ts.isObjectLiteralExpression(node)) {
    const path = prop(node, "path");
    const here =
      path && ts.isStringLiteral(path) ? `${prefix}/${path.text}`.replace(/\/+/g, "/") : prefix;
    if (here !== prefix) routes.add(here);
    const children = prop(node, "children");
    if (children) visit(children, here);
    for (const p of node.properties) if (children !== p.initializer) visit(p, prefix);
    return;
  }
  ts.forEachChild(node, (child) => visit(child, prefix));
}
visit(source, "");

const segs = (p) => p.split("/").filter(Boolean);
const matches = (route, target) => {
  const r = segs(route);
  const t = segs(target);
  return (
    r.length === t.length &&
    r.every((s, i) => s === t[i] || (s.startsWith(":") && t[i].startsWith(":")))
  );
};

const misses = targets.filter(({ path }) => {
  const pathname = path.split("?")[0];
  return ![...routes].some((r) => matches(r, pathname));
});
if (targets.length === 0 || misses.length > 0) {
  for (const m of misses)
    console.error(`check-console-paths: ${m.kind} → ${m.path} has no console route`);
  if (targets.length === 0) console.error("check-console-paths: no targets parsed");
  process.exit(1);
}
console.log(
  `check-console-paths: ${targets.length} targets resolve against ${routes.size} console routes`,
);
