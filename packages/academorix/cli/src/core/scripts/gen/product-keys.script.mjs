#!/usr/bin/env node
// Product keys in the runway files (product boundaries). Dry run by default.
//
//   node packages/academorix/cli/bin/academorix.mjs gen product-keys [--root <dir>]          what it would write
//   node packages/academorix/cli/bin/academorix.mjs gen product-keys [--root <dir>] --apply  write `product: <key>` into the unit files, and the
//                                                               root `products` list
//
// Runway files describe deploy units, so only the files in `deployUnits` of packages/academorix/cli/src/config/structure/product-units.json can
// take a key (the backend is one unit for every service). An empty key writes nothing: no key means platform and core.
// It refuses to write when the tree's schema (packages/academorix/cli/src/config/runway/runway.v2.schema.json) does not know `product` yet, and it
// is idempotent: a file that already has the key is left alone.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const placement = JSON.parse(readFileSync(resolve(here, "data/product-units.json"), "utf8"));

/** The edits for a tree: [{ file, action, line }]. Pure over the files it reads. */
export function planKeys(root) {
  const schema = resolve(root, "packages/academorix/cli/src/config/runway/runway.v2.schema.json");
  let knows = false;
  try {
    knows = Boolean(JSON.parse(readFileSync(schema, "utf8")).properties?.product);
  } catch {
    /* no schema or not JSON: it does not know the key */
  }
  const edits = [];
  for (const [file, key] of Object.entries(placement.deployUnits)) {
    if (file.startsWith("_") || !key) continue;
    const path = resolve(root, file);
    if (!existsSync(path)) {
      edits.push({ file, action: "absent", line: null });
      continue;
    }
    const text = readFileSync(path, "utf8");
    if (/^product:/m.test(text)) edits.push({ file, action: "has-key", line: null });
    else if (!/^(kind|unit):/m.test(text)) edits.push({ file, action: "no-anchor", line: null });
    else edits.push({ file, action: "add", line: `product: ${key}` });
  }
  const names = placement.products.filter((p) => p !== "platform" && p !== "academorix");
  return { schemaKnowsProduct: knows, edits, products: names };
}

/** Insert `product:` after the `kind:` line, or after the `unit:` line when there is no `kind:`. */
export function withKey(text, line) {
  const anchor = /^kind:.*$/m.test(text) ? /^(kind:.*)$/m : /^(unit:.*)$/m;
  return text.replace(anchor, `$1\n${line}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const root = resolve(
    argv.includes("--root")
      ? argv[argv.indexOf("--root") + 1]
      : resolve(here, "../../../../../../.."),
  );
  const plan = planKeys(root);
  for (const e of plan.edits) console.log(`${e.file}: ${e.action}${e.line ? ` (${e.line})` : ""}`);
  console.log(
    `root runway.yaml products: [${plan.products.join(", ")}]; schema knows product: ${plan.schemaKnowsProduct}`,
  );
  if (argv.includes("--apply")) {
    if (!plan.schemaKnowsProduct) {
      console.error(
        "product-keys: refused: this tree's runway schema has no `product` key yet (feat/deploy-units-2026-11-16, 7515902a5).",
      );
      process.exit(2);
    }
    for (const e of plan.edits.filter((x) => x.action === "add")) {
      const path = resolve(root, e.file);
      writeFileSync(path, withKey(readFileSync(path, "utf8"), e.line));
    }
    const rootFile = resolve(root, "runway.yaml");
    const rt = readFileSync(rootFile, "utf8");
    const list = `products: [${plan.products.join(", ")}]`;
    writeFileSync(
      rootFile,
      /^products:.*$/m.test(rt)
        ? rt.replace(/^products:.*$/m, list)
        : `${rt.trimEnd()}\n\n${list}\n`,
    );
  }
}
