// OS code signing for the desktop release (backlog 3D.11). Run by .github/workflows/desktop-release.yml
// once per matrix OS: checks which signing values the vault (Infisical /ci) and the repository variables
// provide, by NAME only, and writes the Tauri config overlay that OS needs. A human sets every value.
//
//   node scripts/desktop-signing.mjs <macos|windows|linux> <production|staging>
//
// Production refuses to build an unsigned installer (or one without the updater public key); staging
// builds unsigned with a warning, so the pipeline works before the certificates exist.
import { appendFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The overlay path, relative to apps/console (tauri-action's projectPath). */
export const OVERLAY = "src-tauri/tauri.signing.conf.json";

// Every OS: the updater's minisign public key (a repository variable, compiled in by src/lib.rs).
const COMMON = ["ACADEMORIX_UPDATER_PUBKEY"];

/** Names each OS needs. Tauri's CLI and appimagetool read these from the environment. */
export const REQUIRED = {
  // Developer ID Application certificate (.p12, base64) + notarisation with an app-specific password.
  macos: [
    "APPLE_CERTIFICATE",
    "APPLE_CERTIFICATE_PASSWORD",
    "APPLE_SIGNING_IDENTITY",
    "APPLE_ID",
    "APPLE_PASSWORD",
    "APPLE_TEAM_ID",
  ],
  // Azure Trusted Signing (an EV certificate cannot be exported to CI): a service principal (vault)
  // plus the endpoint / account / certificate profile (repository variables).
  windows: [
    "AZURE_CLIENT_ID",
    "AZURE_CLIENT_SECRET",
    "AZURE_TENANT_ID",
    "AZURE_TRUSTED_SIGNING_ENDPOINT",
    "AZURE_TRUSTED_SIGNING_ACCOUNT",
    "AZURE_TRUSTED_SIGNING_PROFILE",
  ],
  // AppImage signed by appimagetool with the release GPG key (imported by the workflow).
  linux: ["LINUX_GPG_PRIVATE_KEY", "LINUX_GPG_PASSPHRASE", "LINUX_GPG_KEY_ID"],
};

const present = (env, name) => typeof env[name] === "string" && env[name].trim() !== "";

/**
 * @param {"macos"|"windows"|"linux"} os
 * @param {Record<string, string | undefined>} env
 * @returns {{ signed: boolean, missing: string[], overlay: object | null }}
 */
export function planSigning(os, env) {
  const names = REQUIRED[os];
  if (!names) throw new Error(`unknown OS "${os}" (macos | windows | linux)`);
  const missing = [...COMMON, ...names].filter((n) => !present(env, n));
  const signed = names.every((n) => present(env, n));
  // Only Windows needs config: Tauri runs this per binary and installer (`%1` is the file).
  const overlay =
    os === "windows" && signed
      ? {
          bundle: {
            windows: {
              signCommand: {
                cmd: "trusted-signing-cli",
                args: [
                  "-e",
                  env.AZURE_TRUSTED_SIGNING_ENDPOINT.trim(),
                  "-a",
                  env.AZURE_TRUSTED_SIGNING_ACCOUNT.trim(),
                  "-c",
                  env.AZURE_TRUSTED_SIGNING_PROFILE.trim(),
                  "-d",
                  "Academorix Console",
                  "%1",
                ],
              },
            },
          },
        }
      : null;
  return { signed, missing, overlay };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [os, channel] = process.argv.slice(2);
  const { signed, missing, overlay } = planSigning(os, process.env);
  const out = (line) =>
    process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
  if (overlay)
    writeFileSync(new URL(`../${OVERLAY}`, import.meta.url), JSON.stringify(overlay, null, 2));
  out(`signed=${signed}`);
  out(`args=${overlay ? `--config ${OVERLAY}` : ""}`);
  if (missing.length) {
    const level = channel === "production" ? "error" : "warning";
    console.log(
      `::${level}::${os} release is missing ${missing.join(", ")} (backlog 3D.11; a human sets them).`,
    );
    if (channel === "production") process.exit(1);
  }
}
