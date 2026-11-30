import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { serviceRootOf, serviceSources } from "../source-tree";

const put = (root: string, rel: string): void => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), "export const x = 1;\n");
};

describe("source-tree: the files a source guard reads", () => {
  const root = mkdtempSync(join(tmpdir(), "source-tree-"));
  for (const f of [
    "encore.service.ts",
    "src/modules/a/actions/api.ts",
    "src/modules/b/functions/rules.ts",
    "src/modules/b/__tests__/rules.test.ts",
    "src/infra/types.d.ts",
    "src/database/migrations/1_init.up.sql",
  ])
    put(root, f);

  it("finds the service folder from a file or a folder inside it", () => {
    expect(serviceRootOf(join(root, "src/modules/a/actions"))).toBe(root);
    expect(serviceRootOf(join(root, "src/modules/a/actions/api.ts"))).toBe(root);
  });

  it("lists the source files at any depth, without tests, declaration files and other languages", () => {
    expect(
      serviceSources(join(root, "src/modules/b/__tests__")).map((p) => p.slice(root.length + 1)),
    ).toEqual([
      "encore.service.ts",
      "src/modules/a/actions/api.ts",
      "src/modules/b/functions/rules.ts",
    ]);
  });
});
