#!/usr/bin/env node
// Issue register C-37 sweep list (heuristic, not a gate): the `idempotent(...)` call sites in
// services/ whose callback still authorises inside it (requirePermission / can / notFound /
// permissionDenied in the callback text). Move the check in front of the helper, then the site
// drops off this list. Usage: node tools/scripts/idem-sweep.mjs [--count]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const AUTHZ =
  /\b(requirePermission|can|mustCan|assertCan|permissionDenied|notFound)\s*\(|APIError\.(permissionDenied|notFound)/;
const sites = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === "node_modules" || f.startsWith(".")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.includes("lib/idempotency.ts"))
      scan(p);
  }
};
function scan(path) {
  const src = readFileSync(path, "utf8");
  const re = /\b(idempotent|once)\(/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) break;
    }
    const body = src.slice(m.index, i);
    const cb = body.indexOf("=>");
    if (cb >= 0 && AUTHZ.test(body.slice(cb)))
      sites.push(`${path}:${src.slice(0, m.index).split("\n").length}`);
  }
}
walk(join(process.cwd(), "services"));
if (process.argv.includes("--count")) console.log(sites.length);
else console.log(sites.map((s) => s.replace(`${process.cwd()}/`, "")).join("\n"));
