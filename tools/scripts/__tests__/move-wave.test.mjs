// Academorix file contract:
// Purpose: proves the wave tool reads the typed client the way Encore writes it and names exactly the types that changed namespace after a move.
// Boundary: pure functions on small client excerpts; the wave itself (git, Encore, the generator) is exercised by running it on a service.
// Runtime: node
// Governing contract: encore-gen's rule that a moved service leaves the typed client byte-identical
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { carveOutEdits, declaringFiles, renamedTypes, typeKeys, wrap } from "../move-wave.mjs";

const BEFORE = `export namespace structure {
    export interface OrganizationWire {
        id: string
    }
    export interface RegionWire {
        id: string
    }
    export type Mode = "a" | "b"
}
export namespace people {
    export interface OrganizationWire {
        id: string
    }
}
`;
const AFTER = `export namespace structure {
    export type Mode = "a" | "b"
}
export namespace people {
    export interface OrganizationWire {
        id: string
    }
}
export namespace types {
    export interface OrganizationWire {
        id: string
    }
    export interface RegionWire {
        id: string
    }
}
`;

test("types are keyed by the namespace that declares them", () => {
  assert.deepEqual([...typeKeys(BEFORE)].sort(), [
    "people.OrganizationWire",
    "structure.Mode",
    "structure.OrganizationWire",
    "structure.RegionWire",
  ]);
});

test("a type that left its namespace is named, once, and one that stayed is not", () => {
  assert.deepEqual(renamedTypes(BEFORE, AFTER).sort(), ["OrganizationWire", "RegionWire"]);
  assert.deepEqual(renamedTypes(BEFORE, BEFORE), []);
});

test("a new type in a new namespace alone is not a rename", () => {
  assert.deepEqual(
    renamedTypes(
      BEFORE,
      `${BEFORE}export namespace extra {\n    export interface Added {\n    }\n}\n`,
    ),
    [],
  );
});

test("a long message line is wrapped at word boundaries and a short one is left alone", () => {
  assert.deepEqual(wrap("short line", 20), ["short line"]);
  const lines = wrap("one two three four five six seven eight nine ten", 15);
  assert.ok(lines.every((l) => l.length <= 15));
  assert.equal(lines.join(" "), "one two three four five six seven eight nine ten");
});

test("a type is found in the file that declares it, exported or not", () => {
  const dir = mkdtempSync(join(tmpdir(), "declaring-"));
  try {
    mkdirSync(join(dir, "src"));
    writeFileSync(
      join(dir, "a.ts"),
      "interface LocalRequest {\n  id: string;\n}\nexport const x = 1;\n",
    );
    writeFileSync(
      join(dir, "src/b.ts"),
      "export interface SharedWire {\n}\nexport type { Elsewhere } from './c';\n",
    );
    assert.deepEqual(
      declaringFiles(dir, "LocalRequest").map((f) => f.replace(dir, "")),
      ["/a.ts"],
    );
    assert.deepEqual(
      declaringFiles(dir, "SharedWire").map((f) => f.replace(dir, "")),
      ["/src/b.ts"],
    );
    writeFileSync(join(dir, "a.test.ts"), "interface LocalRequest {\n}\n");
    assert.deepEqual(
      declaringFiles(dir, "LocalRequest").map((f) => f.replace(dir, "")),
      ["/a.ts"],
    ); // a test never declares a client type
    assert.deepEqual(declaringFiles(dir, "Missing"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a move that would edit a file of the fourteen is named, edits inside the unit or elsewhere are not", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const plan = {
    edits: [
      { file: join(root, "services/platform/live/src/a.ts") },
      { file: join(root, "services/academy/attendance/events.ts") },
      { file: join(root, "services/platform/files/x.ts") },
    ],
  };
  assert.deepEqual(carveOutEdits(plan, "services/platform/live"), [
    "services/academy/attendance/events.ts",
  ]);
  assert.deepEqual(
    carveOutEdits(
      { edits: [{ file: join(root, "services/academy/attendance/src/a.ts") }] },
      "services/academy/attendance",
    ),
    [],
  );
});
