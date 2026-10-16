import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/*
 * WebdriverIO + tauri-driver smoke of the desktop app (backlog 3D.14, docs/adr/0021).
 *
 *   DESKTOP_APP_PATH   the built executable (apps/console/src-tauri/target/<…>/release/academorix-console[.exe])
 *
 * tauri-driver wraps WebKitWebDriver (Linux) and msedgedriver (Windows). macOS has no WKWebView
 * driver, so the macOS leg of the release build is verified by the unit tests and a manual
 * checklist (apps/console/src-tauri/README.md). Needs `tauri-driver` on PATH
 * (`cargo install tauri-driver --locked`); nothing here talks to an academy: the signed-out
 * screens are what's exercised.
 */
const application = process.env.DESKTOP_APP_PATH ? resolve(process.env.DESKTOP_APP_PATH) : "";
let driver: ChildProcess | undefined;

export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./specs/**/*.ts"],
  maxInstances: 1,
  hostname: "127.0.0.1",
  port: 4444,
  capabilities: [
    {
      // tauri-driver's own capability, not in WebdriverIO's types.
      "tauri:options": { application },
    } as WebdriverIO.Capabilities,
  ],
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { ui: "bdd", timeout: 90_000 },
  logLevel: "warn",

  onPrepare() {
    if (!application || !existsSync(application))
      throw new Error("Set DESKTOP_APP_PATH to the built desktop app executable.");
  },
  beforeSession() {
    driver = spawn(join(homedir(), ".cargo", "bin", "tauri-driver"), [], {
      stdio: [null, process.stdout, process.stderr],
    });
  },
  afterSession() {
    driver?.kill();
  },
};
