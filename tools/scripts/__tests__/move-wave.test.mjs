// Academorix file contract:
// Purpose: proves the wave tool reads the typed client the way Encore writes it and names exactly the types that changed namespace after a move.
// Boundary: pure functions on small client excerpts; the wave itself (git, Encore, the generator) is exercised by running it on a service.
// Runtime: node
// Governing contract: encore-gen's rule that a moved service leaves the typed client byte-identical
import assert from "node:assert/strict";
import { test } from "node:test";
import { renamedTypes, typeKeys, wrap } from "../move-wave.mjs";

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
