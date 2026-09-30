#!/usr/bin/env node

/**
 * Console Production Readiness Verification
 *
 * Run this script to verify the console app is production-ready:
 *   node scripts/production-check.mjs
 */

import { exec } from "child_process";
import { promisify } from "util";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

const execAsync = promisify(exec);

import { dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const checks = [];

function check(name, fn) {
  checks.push({ name, fn });
}

async function run() {
  console.log("🔍 Console Production Readiness Check\n");
  console.log("=".repeat(60) + "\n");

  let passed = 0;
  let failed = 0;

  for (const { name, fn } of checks) {
    try {
      const result = await fn();
      if (result.success) {
        console.log(`✅ ${name}`);
        if (result.message) console.log(`   ${result.message}`);
        passed++;
      } else {
        console.log(`❌ ${name}`);
        if (result.message) console.log(`   ${result.message}`);
        failed++;
      }
    } catch (error) {
      console.log(`❌ ${name}`);
      console.log(`   Error: ${error.message}`);
      failed++;
    }
    console.log();
  }

  console.log("=".repeat(60) + "\n");
  console.log(`Results: ${passed} passed, ${failed} failed\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

// Configuration checks

check("Package.json scripts exist", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8"));
  const required = ["build:prod", "tauri:build", "typecheck", "lint"];
  const missing = required.filter((s) => !pkg.scripts[s]);

  return {
    success: missing.length === 0,
    message: missing.length > 0 ? `Missing: ${missing.join(", ")}` : "All scripts present",
  };
});

check("Tauri configuration exists", () => {
  const exists = existsSync(join(ROOT, "src-tauri/tauri.conf.json"));
  return {
    success: exists,
    message: exists ? "Tauri configured" : "src-tauri/tauri.conf.json not found",
  };
});

check("Wrangler configuration exists", () => {
  const exists = existsSync(join(ROOT, "wrangler.jsonc"));
  return {
    success: exists,
    message: exists ? "Wrangler configured" : "wrangler.jsonc not found",
  };
});

check("PWA manifest configured", () => {
  const viteConfig = readFileSync(join(ROOT, "vite.config.ts"), "utf-8");
  const hasPWA = viteConfig.includes("VitePWA") && viteConfig.includes("manifest:");
  return {
    success: hasPWA,
    message: hasPWA ? "PWA plugin configured" : "PWA plugin not found",
  };
});

check("RTL utilities present", () => {
  const sampleFile = readFileSync(join(ROOT, "src/routes/sign-in.tsx"), "utf-8");
  const hasRTL = sampleFile.includes("rtl:");
  return {
    success: hasRTL,
    message: hasRTL ? "RTL utilities found" : "No RTL utilities detected",
  };
});

check("HTTP integration present", () => {
  const liveFile = readFileSync(join(ROOT, "src/lib/live.ts"), "utf-8");
  const hasHTTP = liveFile.includes("createHttpClient") && liveFile.includes("VITE_API_MODE");
  return {
    success: hasHTTP,
    message: hasHTTP ? "HTTP client configured" : "HTTP integration incomplete",
  };
});

check("TypeScript compiles", async () => {
  try {
    await execAsync("pnpm typecheck", { cwd: ROOT });
    return { success: true, message: "No TypeScript errors" };
  } catch (error) {
    return { success: false, message: "TypeScript compilation failed" };
  }
});

check("Production build succeeds", async () => {
  try {
    const env = {
      ...process.env,
      VITE_APP_ENV: "production",
      VITE_API_MODE: "http",
      VITE_API_URL: "https://api.academorix.app",
    };

    await execAsync("pnpm build", {
      cwd: ROOT,
      env,
      maxBuffer: 10 * 1024 * 1024,
    });

    return { success: true, message: "Build completed successfully" };
  } catch (error) {
    return { success: false, message: `Build failed: ${error.message.slice(0, 100)}` };
  }
});

check("Bundle size within budget", async () => {
  try {
    const { stdout } = await execAsync("gzip -c dist/assets/index*.js | wc -c", { cwd: ROOT });
    const size = parseInt(stdout.trim());
    const budget = 1_500_000; // 1.5MB

    return {
      success: size < budget,
      message: `Total gzipped: ${(size / 1024).toFixed(0)} KB (budget: ${(budget / 1024).toFixed(0)} KB)`,
    };
  } catch (error) {
    return { success: false, message: "Could not calculate bundle size" };
  }
});

check("Fixtures stripped in production", async () => {
  try {
    const { stdout } = await execAsync('grep -r "__FIXTURES__" dist/assets/*.js | head -1', {
      cwd: ROOT,
    });
    // Should not find fixtures in production build
    return {
      success: !stdout || stdout.includes("false"),
      message: stdout ? "Fixtures found in bundle!" : "Fixtures stripped",
    };
  } catch {
    // No matches is good
    return { success: true, message: "Fixtures stripped" };
  }
});

check("CI workflow files exist", () => {
  const sizeCheck = existsSync(join(ROOT, "../../.github/workflows/console-size-check.yml"));
  const a11yCheck = existsSync(join(ROOT, "../../.github/workflows/console-a11y.yml"));

  return {
    success: sizeCheck && a11yCheck,
    message:
      sizeCheck && a11yCheck
        ? "All CI workflows present"
        : `Missing: ${!sizeCheck ? "size-check " : ""}${!a11yCheck ? "a11y-check" : ""}`,
  };
});

// Run all checks
run().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
