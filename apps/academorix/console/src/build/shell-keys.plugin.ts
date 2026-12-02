// Which catalogue keys does console code read, file by file? (27 Nov 2026)
//
// The scan itself (key literals, the import graph, the workspace packages' sources) is shared with Oversight:
// packages/figentra/i18n/src/core/strings/scan.ts (ACA-3049). This file is the console's part: its `@/` folder and
// the shell's graph (SHELL_ENTRIES, src/build/shell-strings.plugin.ts), for src/build/catalog-namespaces.plugin.ts.
import { join } from "node:path";

// By the package's name: its `node` export condition is the source, so vite.config.ts loads it before any dist/.
import {
  resolveImport,
  scanGraph,
  sourceReader,
  workspacePackages,
  type GraphScan,
  type SourceReader,
} from "@academorix/i18n/strings/scan";
import { SHELL_ENTRIES } from "./shell-strings.plugin.ts";

/** How specifiers resolve to source files under `root` (the console's `@/`, packages' sources). */
export function resolverFor(root: string): (spec: string, from: string) => string | null {
  const srcDir = join(root, "apps", "academorix", "console", "src");
  const packages = workspacePackages(root);
  return (spec, from) => resolveImport(spec, from, srcDir, packages);
}

/** Every source file the shell reaches by static imports, and the key literals they hold. */
export function shellReach(root: string, read: SourceReader = sourceReader()): GraphScan {
  return scanGraph(
    SHELL_ENTRIES.map((e) => join(root, e)),
    resolverFor(root),
    read,
  );
}
