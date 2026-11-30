import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/*
 * Tests that guard a service's source ("every query names tenant_id", "no log call receives a value") read the
 * service's files by path. A service keeps its code under src/ (src/modules/<module>/<kind>), so those tests walk
 * the whole service instead of one folder: this is the one walker they share.
 */

const SKIP = new Set([
  "node_modules",
  "encore.gen",
  ".encore",
  "dist",
  ".turbo",
  "__tests__",
  "__snapshots__",
]);

/** The folder of the service a path belongs to: the nearest folder up from `from` that holds an encore.service.ts. */
export function serviceRootOf(from: string): string {
  let dir = existsSync(from) && statSync(from).isDirectory() ? from : dirname(from);
  while (!existsSync(join(dir, "encore.service.ts"))) {
    const up = dirname(dir);
    if (up === dir) throw new Error(`no encore.service.ts above ${from}`);
    dir = up;
  }
  return dir;
}

/** Every TypeScript source file of the service that holds `from`, at any depth, as absolute paths in a stable order (tests, declarations and generated folders left out). */
export function serviceSources(from: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (SKIP.has(name) || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (
        /\.tsx?$/.test(name) &&
        !/\.(test|spec)\.tsx?$/.test(name) &&
        !name.endsWith(".d.ts")
      )
        out.push(path);
    }
  };
  walk(serviceRootOf(from));
  return out;
}
