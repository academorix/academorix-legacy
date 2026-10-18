#!/usr/bin/env node
/**
 * Fail when app.json `version` and store.config.json `apple.version` differ, runtimeVersion policy is
 * not `appVersion`, the production profile does not pin EXPO_PUBLIC_APP_ENV=production, or an EAS workflow matches builds to updates another way (scripts/runtime-policy.mjs).
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { workflowRuntimeErrors } from "./runtime-policy.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (f) => JSON.parse(readFileSync(join(root, f), "utf8"));
const expo = read("app.json").expo;
const store = read("store.config.json");

const errors = [];
if (expo.version !== store.apple?.version)
  errors.push(
    `app.json version ${expo.version} != store.config.json apple.version ${store.apple?.version}`,
  );
// appVersion policy: an OTA update reaches every build with the same version (runbooks/mobile-release.md section 1).
if (expo.runtimeVersion?.policy !== "appVersion")
  errors.push(
    `runtimeVersion.policy must be "appVersion", got ${JSON.stringify(expo.runtimeVersion)}`,
  );

// A store build without EXPO_PUBLIC_APP_ENV falls back to development: every module on, local API.
const prodEnv = read("eas.json").build?.production?.env?.EXPO_PUBLIC_APP_ENV;
if (prodEnv !== "production")
  errors.push(
    `eas.json build.production.env.EXPO_PUBLIC_APP_ENV must be "production", got ${prodEnv}`,
  );

const wfDir = join(root, ".eas", "workflows");
const workflows = Object.fromEntries(
  readdirSync(wfDir)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => [f, readFileSync(join(wfDir, f), "utf8")]),
);
errors.push(...workflowRuntimeErrors(expo.runtimeVersion?.policy, workflows));

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`store version ok (${expo.version}, runtimeVersion appVersion, workflows agree)`);
