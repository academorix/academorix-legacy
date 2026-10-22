#!/usr/bin/env node
// Runs a HeroUI Pro package's own installer (it downloads the licensed payload) only where it can
// work: with HEROUI_AUTH_TOKEN set (EAS, CI, the EC2 test boxes) or on macOS, where `heroui-pro
// login` stored a keyring credential. Anywhere else — Encore's Linux build image, which installs the
// whole workspace to build the backend — the installer falls back to an interactive sign-in and
// hangs the build, so it is skipped. pnpm-workspace.yaml does not let these packages run install
// scripts themselves; this is the only place they run. Usage: heroui-pro-install.mjs <package>
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";

const pkg = process.argv[2];
if (!pkg) {
  console.error("usage: heroui-pro-install.mjs <package>");
  process.exit(1);
}
// EAS builds the mobile app only, but `pnpm install` runs every workspace's postinstall; the web
// apps' licence (@heroui-pro/react) is not on the EAS token and its failure aborts the build.
if (process.env.EAS_BUILD && pkg !== "heroui-native-pro") {
  console.log(`${pkg}: not needed for an EAS (mobile) build; skipped.`);
  process.exit(0);
}
const canInstall = Boolean(process.env.HEROUI_AUTH_TOKEN) || process.platform === "darwin";
if (!canInstall) {
  console.log(`${pkg}: no HEROUI_AUTH_TOKEN and no keyring on this platform; skipped.`);
  process.exit(0);
}
const link = join(process.cwd(), "node_modules", pkg);
const installer = existsSync(link)
  ? join(realpathSync(link), "dist", "postinstall", "index.js")
  : "";
if (!installer || !existsSync(installer)) {
  console.log(`${pkg}: installer not found; skipped.`);
  process.exit(0);
}
// Several workspaces share one store copy and pnpm runs their postinstalls in parallel; two
// installers rewriting the same directory race (ENOENT scandir), so they take turns.
const lock = `${realpathSync(link)}.install-lock`;
for (let waited = 0; ; waited += 1) {
  try {
    mkdirSync(lock);
    break;
  } catch {
    if (waited > 600) rmSync(lock, { recursive: true, force: true }); // stale after ~5 min
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}
const result = spawnSync(process.execPath, [installer], {
  cwd: realpathSync(link),
  stdio: "inherit",
});
rmSync(lock, { recursive: true, force: true });
process.exit(result.status ?? 1);
