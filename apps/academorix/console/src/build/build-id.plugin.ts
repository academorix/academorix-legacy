// The console's build id and the file that names it (ACA-2936).
//
// An open tab keeps the build it loaded. To tell the person a newer one is live, the page needs two
// things that agree: the id of the build it is running, and a small file the host serves fresh that
// names the build now deployed. `vite.config.ts` defines the first as `__BUILD_ID__` and this plugin
// writes the second as `version.json` at the root of `dist/` (the worker revalidates every file outside
// `/assets/`, `assetCachePolicy` in src/worker/hosts.ts, so a deploy shows at once). Both come from the
// same id, so a build never disagrees with its own file. The id is a commit (the CI's `GITHUB_SHA`, or
// `VITE_BUILD_ID`), else a time stamp: a local build is then still different from the last one.
//
// No secret and no personal data: a commit id is public in the repository, and the file holds nothing else.
import type { Plugin } from "vite";

/** Where the built file is served from (the root of the site). */
export const VERSION_FILE = "version.json";

/** The id of one build: an explicit `VITE_BUILD_ID`, else the commit the CI builds, else the time. */
export function buildId(
  env: Readonly<Record<string, string | undefined>>,
  now: number = Date.now(),
): string {
  const given = (env.VITE_BUILD_ID ?? env.GITHUB_SHA ?? env.CF_PAGES_COMMIT_SHA ?? "").trim();
  if (/^[0-9a-zA-Z._-]{4,64}$/.test(given)) return given.slice(0, 12);
  return `t${now.toString(36)}`;
}

/** The text of `version.json` for a build id. */
export function versionFileText(id: string): string {
  return `${JSON.stringify({ build: id })}\n`;
}

/** Writes `version.json` into the build output (build only: in development there is no deploy to notice). */
export function versionFile(id: string): Plugin {
  return {
    name: "console-version-file",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: VERSION_FILE, source: versionFileText(id) });
    },
  };
}
