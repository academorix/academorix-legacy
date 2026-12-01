/**
 * The id of the build this page was loaded from (ACA-2936): `vite.config.ts` defines it from
 * `buildId` (src/build/build-id.plugin.ts), the same id the build writes into `version.json`. A page
 * that finds a different id in that file knows a newer build is live.
 */
declare const __BUILD_ID__: string;
