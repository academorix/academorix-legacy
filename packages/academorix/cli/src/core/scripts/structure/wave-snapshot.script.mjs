#!/usr/bin/env node
// Academorix file contract:
// Purpose: records what a service move must leave unchanged, in a file to compare before and after: the typed Encore client as `encore gen client` writes it, and the generated surface of a kit service.
// Boundary: writes only the file it is given; the client mode needs the Encore CLI (run it through `box-heavy --`), the surface mode only reads the declaration. The app slug in the client is normalised exactly as services/scripts/gen-client.mjs does.
// Runtime: node
// Governing contract: encore-gen's rule for a moved service: `--surface` equal and `encore gen client` byte-identical before and after
//
//   box-heavy -- node packages/academorix/cli/bin/academorix.mjs structure wave-snapshot client /tmp/before-client.ts
//   node packages/academorix/cli/bin/academorix.mjs structure wave-snapshot surface academy/structure /tmp/before-surface.txt
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");

/** The client source with the machine's app slug replaced by `academorix`, as gen-client.mjs does. */
export function normaliseClient(src) {
  const slug = src.match(/Client is an API client for the (\S+) Encore application/)?.[1];
  if (!slug || slug === "academorix") return src;
  const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return src
    .replace(new RegExp(`\\b${esc}(?=\\.encr\\.app|-Generated-TS-Client)`, "g"), "academorix")
    .replace(new RegExp(`-${esc}\\.encr\\.app`, "g"), "-academorix.encr.app")
    .replace(new RegExp(`the ${esc} Encore application`, "g"), "the academorix Encore application");
}

/** Writes the normalised typed client to `out`. */
export function snapshotClient(out) {
  const dir = mkdtempSync(join(tmpdir(), "wave-client-"));
  try {
    const raw = join(dir, "encore-client.ts");
    execFileSync(
      "encore",
      ["gen", "client", "--lang=typescript", `--output=${raw}`, "--env=local"],
      {
        cwd: join(repo, "services"),
        stdio: ["ignore", "inherit", "inherit"],
      },
    );
    writeFileSync(out, normaliseClient(readFileSync(raw, "utf8")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Writes `gen-service.mjs <service> --surface` to `out`. */
export function snapshotSurface(service, out) {
  writeFileSync(
    out,
    execFileSync(
      "node",
      ["packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs", service, "--surface"],
      {
        cwd: repo,
        encoding: "utf8",
      },
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, a, b] = process.argv.slice(2);
  if (mode === "client" && a) snapshotClient(resolve(a));
  else if (mode === "surface" && a && b) snapshotSurface(a, resolve(b));
  else {
    console.error("usage: wave-snapshot.mjs client <out> | surface <domain>/<service> <out>");
    process.exit(1);
  }
}
