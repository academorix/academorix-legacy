import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SOURCES, type GeneratorInputs } from "./render.ts";

/** The repository root (this file is packages/academorix/console-notice/generator/inputs.ts). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The artwork and every catalogue, read from the repository. */
export function readInputs(root: string = ROOT): GeneratorInputs {
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const catalogs: Record<string, Record<string, unknown>> = {};
  for (const name of readdirSync(join(root, SOURCES.catalogs))) {
    // The flat catalogues only (`en.json`, `pt-BR.json` …); `oversight-coverage.json` is a manifest.
    const match = /^([a-z]{2,3}(?:-[A-Za-z]+)?)\.json$/.exec(name);
    if (!match || match[1] === undefined) continue;
    const parsed: unknown = JSON.parse(read(join(SOURCES.catalogs, name)));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      catalogs[match[1]] = Object.fromEntries(Object.entries(parsed));
  }
  return {
    logo: read(SOURCES.logo),
    volt: read(SOURCES.volt),
    graphite: read(SOURCES.graphite),
    catalogs,
  };
}

/** The committed generated module. */
export function readCommitted(root: string = ROOT): string {
  return readFileSync(join(root, SOURCES.output), "utf8");
}
