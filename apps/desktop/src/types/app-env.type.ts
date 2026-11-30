// Academorix file contract:
// Purpose: the static facts a desktop build is made with (dist/app-env.json, written by scripts/write-app-env.mjs).
// Boundary: data only; checked by functions/app-env.function.ts before the app uses any of it. No secret ever.
// Runtime: Electron main process and the build script.
// Governing contract: apps/desktop/README.md ("Build facts").

export type AppEnvName = "development" | "staging" | "production";

export interface AppEnv {
  env: AppEnvName;
  /** The API origin the console calls, the CSP allows and the sign-out goes to. */
  apiUrl: string;
  /** https origins pictures may load from; empty means any https host, as the Tauri build. */
  imgHosts: readonly string[];
  /** One more console apex this build recognises (`VITE_CONSOLE_APEX`), or null. */
  consoleApex: string | null;
  /** The console's version, shown in the user agent and the update feed. */
  version: string;
}

/** Who the app is on this computer: the keychain service, the bundle id and the URL scheme. */
export interface AppIdentity {
  appId: string;
  scheme: string;
  productName: string;
}
