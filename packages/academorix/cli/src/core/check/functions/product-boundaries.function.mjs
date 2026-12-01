// repo-check adapter: product boundaries (17 Nov 2026), REPORT ONLY.
//
// Reads the unit placement (packages/academorix/cli/src/config/structure/product-units.json), the imports and the calls between
// services, and lists where one product reaches into another product's code, where the platform reaches
// into a product, and every processor call outside the PaymentProvider seam. It never blocks: every
// finding is `blocking: false`, and the build lane decides when a rule starts to block (PRODUCT-BOUNDARIES.md
// section 7: first report, then fail only for a NEW crossing, with today's crossings kept in a list that
// may only shrink). Two views: the accepted products (oversight, vision, venue, pay, platform; the rest
// fold into academorix) produce warnings; the full list of provisional keys is one summary line, and the
// generated map has all of it.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { finding } from "./findings.function.mjs";
import { buildMap, foldProduct } from "#core/structure/functions/product-map.function.mjs";
import { isLink } from "#core/structure/functions/product-map-summary.function.mjs";
import { MAP_PATH, documentOf, render } from "#core/scripts/structure/product-map.script.mjs";

const CHECK = "product-boundaries";

export async function run({ root }) {
  const out = [];
  const map = buildMap(root);
  const { placement, placer, units, edges, processors } = map;
  if (!placement.units || !Object.keys(placement.units).length)
    return [
      finding({
        check: CHECK,
        rule: "no-placement",
        severity: "warn",
        path: "packages/academorix/cli/src/config/structure/product-units.json",
        message: "No unit is placed in a product.",
        fix: "Restore the placement table.",
      }),
    ];

  for (const u of units) {
    const p = placer.ofUnit(u.id).product;
    if (!p)
      out.push(
        finding({
          check: CHECK,
          rule: "unplaced-unit",
          severity: "warn",
          path: u.id,
          message: `${u.id} is not placed in a product.`,
          fix: "Add it to packages/academorix/cli/src/config/structure/product-units.json.",
        }),
      );
    else if (!placement.products.includes(p))
      out.push(
        finding({
          check: CHECK,
          rule: "unknown-product",
          severity: "warn",
          path: u.id,
          message: `${u.id} names the product "${p}", which is not in the product list.`,
        }),
      );
  }

  const fold = (p) => foldProduct(placement, p);
  for (const r of edges.filter(isLink)) {
    const a = fold(r.fromProduct);
    const b = fold(r.toProduct);
    if (!a || !b || a === b) continue;
    if (r.kind === "shell") continue;
    const what = r.names.length ? ` (${r.names.slice(0, 3).join(", ")})` : "";
    if (a === "platform")
      out.push(
        finding({
          check: CHECK,
          rule: "platform-reaches-product",
          severity: "warn",
          path: r.path,
          line: r.line,
          message: `The platform (${r.from}) reaches ${r.to}, a ${b} unit${what}.`,
          fix: "The platform must not know a product: invert it with an event or a registration the product makes.",
        }),
      );
    else if (b !== "platform")
      out.push(
        finding({
          check: CHECK,
          rule: "product-crossing",
          severity: "warn",
          path: r.path,
          line: r.line,
          message: `${a} (${r.from}) reaches ${b} (${r.to})${what}.`,
          fix: "Reach another product only through its contracts.",
        }),
      );
  }

  for (const c of processors.filter((x) => !x.inSeam && !x.test))
    out.push(
      finding({
        check: CHECK,
        rule: "processor-outside-seam",
        severity: "warn",
        path: c.path,
        line: c.line,
        message: `A ${c.processor} call outside the PaymentProvider seam: ${c.text}`,
        fix: "Route it through PaymentProvider (services/academorix/money/commerce/src/modules/commerce/services/stripe.service.ts); add no new one.",
      }),
    );

  const doc = documentOf(map);
  const target = resolve(root, MAP_PATH);
  // Compared as data, not bytes: the commit hook's formatter reflows the committed JSON.
  if (!existsSync(target) || !sameJson(readFileSync(target, "utf8"), render(doc)))
    out.push(
      finding({
        check: CHECK,
        rule: "map-stale",
        severity: "info",
        path: MAP_PATH,
        message: "The generated product map does not match the code.",
        fix: "Run `node packages/academorix/cli/bin/academorix.mjs structure product-map` and commit the file.",
        fixable: true,
      }),
    );
  const across = doc.crossings.length;
  const byRule = {};
  for (const f of out) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  const counts = Object.entries(byRule)
    .sort((a, b) => b[1] - a[1])
    .map(([rule, n]) => `${rule} ${n}`)
    .join(", ");
  out.push(
    finding({
      check: CHECK,
      rule: "summary",
      severity: "info",
      message: `${units.length} units, ${doc.unplaced.length} unplaced; ${across} crossings between the ${placement.products.length} provisional product keys (the accepted view is the warnings: ${counts}); ${doc.processorsOutsideSeam.filter((p) => !p.test).length} processor calls outside the seam. Report only: nothing here blocks.`,
    }),
  );
  return out;
}

function sameJson(a, b) {
  try {
    return isDeepStrictEqual(JSON.parse(a), JSON.parse(b));
  } catch {
    return false;
  }
}
