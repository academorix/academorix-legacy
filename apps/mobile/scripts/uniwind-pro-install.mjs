#!/usr/bin/env node
// Runs uniwind-pro's own installer (it downloads the licensed payload) only where it can work:
// with UNIWIND_AUTH_TOKEN set (EAS, CI) or on macOS, where `uniwind-pro login` stored a keyring
// credential. Anywhere else — Encore's Linux build image, which installs the whole workspace to
// build the backend and has neither a token nor a keyring — it skips instead of failing the
// install. pnpm-workspace.yaml does not let uniwind-pro run install scripts itself; this is the
// only place it runs.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const canInstall = Boolean(process.env.UNIWIND_AUTH_TOKEN) || process.platform === "darwin";
if (!canInstall) {
  console.log("uniwind-pro: no UNIWIND_AUTH_TOKEN and no keyring on this platform; skipped.");
  process.exit(0);
}

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("uniwind/package.json"));
const installer = join(root, "pre", "postinstall", "index.js");
if (!existsSync(installer)) {
  console.log("uniwind-pro: installer not found (payload already installed); skipped.");
  process.exit(0);
}

const result = spawnSync(process.execPath, [installer], { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);
