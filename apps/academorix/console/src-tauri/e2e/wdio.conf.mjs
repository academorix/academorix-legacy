// Drives the built desktop binary through `tauri-driver` (WebKitWebDriver on Linux, msedgedriver on
// Windows; macOS has no WKWebView driver, so the macOS job only builds, see desktop-e2e.yml).
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin =
  process.env.TAURI_APP_PATH ??
  path.resolve(
    here,
    "../target/release",
    // `mainBinaryName` in tauri.conf.json.
    os.platform() === "win32" ? "Academorix.exe" : "Academorix",
  );
let driver;

export const config = {
  runner: "local",
  hostname: "127.0.0.1",
  port: 4444,
  specs: ["./__tests__/**/*.test.mjs"],
  maxInstances: 1,
  capabilities: [{ maxInstances: 1, "tauri:options": { application: bin } }],
  reporters: ["spec"],
  framework: "mocha",
  mochaOpts: { timeout: 60000 },
  beforeSession: () => {
    driver = spawn(path.join(os.homedir(), ".cargo", "bin", "tauri-driver"), [], {
      stdio: [null, process.stdout, process.stderr],
      // The app inherits this: a fresh install would otherwise open on the first-run welcome.
      env: { ...process.env, ACADEMORIX_SKIP_WELCOME: "1" },
    });
  },
  afterSession: () => driver?.kill(),
};
