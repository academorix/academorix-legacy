/**
 * Whether this build carries Dev tools (R1-07): `vite.config.ts` defines it from the build's app
 * env (`src/build/dev-tools.plugin.ts` `devToolsBuild`): true for development, staging and preview builds,
 * `false` for production, where the drawer, its import and its strings are compiled out.
 */
declare const __DEV_TOOLS__: boolean;
