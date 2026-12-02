#!/usr/bin/env node
/**
 * Fail when any eas.json build profile (or its android / ios section) asks for a paid-only EAS
 * resource class such as `large`. The rule lives in scripts/eas-resource-class.mjs (ACA-2868).
 */
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { resourceClassErrors } from "./eas-resource-class.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const errors = resourceClassErrors(JSON.parse(readFileSync(join(root, "eas.json"), "utf8")));

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("eas resource class ok (every profile and platform uses the default class)");
