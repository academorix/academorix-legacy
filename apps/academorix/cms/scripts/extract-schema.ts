/**
 * Offline schema extraction for `sanity typegen generate`.
 *
 * `sanity schema extract` resolves the whole Studio workspace, which asks the API for the
 * current user first; that needs network and a login. TypeGen only needs the schema types, so
 * this compiles them locally and writes the same `schema.json`.
 *
 *   pnpm --filter @academorix/cms typegen
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { extractSchema } from "@sanity/schema/_internal";
import { createSchema } from "sanity";

import { schemaTypes } from "../src/constants/schema-types";

const schema = createSchema({ name: "academorix-web", types: schemaTypes });
const extracted = extractSchema(schema, { enforceRequiredFields: true });
const out = resolve(import.meta.dirname, "..", "schema.json");
writeFileSync(out, `${JSON.stringify(extracted, null, 2)}\n`);
console.log(`Wrote ${extracted.length} schema types to ${out}`);
