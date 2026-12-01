/**
 * Whether this build is the desktop app's (`src/build/desktop.plugin.ts` `desktopBuild`): `vite.config.ts`
 * defines it true only when Tauri's CLI runs the build, so in the web console the desktop app's own
 * code (menu, first-run welcome, keychain sign-in, shell sockets, window feel, strings) is compiled
 * out. `scripts/no-desktop-in-web.mjs` checks the web `dist`.
 */
declare const __DESKTOP__: boolean;
