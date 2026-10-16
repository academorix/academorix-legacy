#!/usr/bin/env node
/**
 * Upload the landing's browser source maps to Sentry, then delete them (backlog 1.3).
 * Runs after `opennextjs-cloudflare build` (`build:cf`). Skips, exit 0, unless CI provides
 * `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` (Infisical `/ci`; the token is never printed or written):
 * `next.config.mjs` emits browser maps only under the same condition, so a build without them
 * has nothing to upload and never ships a map. Stack traces match through debug ids.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Where OpenNext puts the static assets the Worker serves at `/_next/static`. */
export const STATIC_DIR = join(WEB, ".open-next", "assets", "_next", "static");
/** The Sentry project for the landing (figentra.yaml `cap-observability`). */
export const PROJECT = "academorix-web";

/** The `sentry-cli` calls for this environment, or null when the upload is switched off. */
export function sentryPlan(env, dir = STATIC_DIR) {
  const org = (env.SENTRY_ORG ?? "").trim();
  const token = (env.SENTRY_AUTH_TOKEN ?? "").trim();
  if (!org || !token || token === "__unset__") return null;
  const release = (env.NEXT_PUBLIC_APP_VERSION ?? "").trim();
  return [
    ["sourcemaps", "inject", dir],
    [
      "sourcemaps",
      "upload",
      dir,
      "--org",
      org,
      "--project",
      PROJECT,
      "--url-prefix",
      "~/_next/static",
      ...(release ? ["--release", release] : []),
    ],
  ];
}

/** Every `.map` file under a directory. */
export function mapFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return mapFiles(path);
    return name.endsWith(".map") ? [path] : [];
  });
}

function main() {
  const plan = sentryPlan(process.env);
  if (!plan) {
    console.log("sentry-sourcemaps: SENTRY_AUTH_TOKEN / SENTRY_ORG not set, skipping the upload");
    return;
  }
  if (!existsSync(STATIC_DIR)) {
    console.error(`sentry-sourcemaps: ${STATIC_DIR} not found; run build:cf first`);
    process.exit(1);
  }
  for (const args of plan) {
    execFileSync("pnpm", ["exec", "sentry-cli", ...args], { cwd: WEB, stdio: "inherit" });
  }
  const maps = mapFiles(STATIC_DIR);
  for (const f of maps) rmSync(f);
  console.log(`sentry-sourcemaps: uploaded, removed ${maps.length} map file(s) from the assets`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
