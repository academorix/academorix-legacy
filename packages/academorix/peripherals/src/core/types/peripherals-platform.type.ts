/**
 * Purpose: `PeripheralsPlatform`, where the app runs, which decides the drivers it may use: `desktop` (Electron, the
 *          drivers in main behind the local Bridge), `native` (Expo, the native modules), `web` (the browser console:
 *          the keystroke scanner only) and `memory` (tests and local development).
 * Boundary: a type only.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one factory picks desktop or native; nothing in the web console beyond PDF printing
 *                     and the keystroke-timing scanner).
 */

/** The running platform. */
export type PeripheralsPlatform = "desktop" | "native" | "web" | "memory";
