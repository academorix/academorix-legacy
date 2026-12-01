import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { lineFindings } from "../../../scripts/import-rules.mjs";

const SCREEN = "src/screens/home.tsx";

describe("check-no-fixtures sees every spelling of an adapter import (ACA-1622)", () => {
  const spellings = [
    'import { fixture } from "@academorix/oversight-api/fixture";',
    "import { fixture } from '@academorix/oversight-api/fixture';",
    'import { fixture } from"@academorix/oversight-api/fixture";',
    "import type { Http } from `@academorix/oversight-api/http`;",
    'export { fixture } from "@academorix/oversight-api/fixture";',
    'export * from "@academorix/oversight-api/http";',
    'import "@academorix/oversight-api/fixture";',
    'const m = await import( "@academorix/oversight-api/fixture" );',
    "const m = import(`@academorix/oversight-api/http`);",
    'const m = require("@academorix/oversight-api/fixture");',
    'import { seed } from "@academorix/oversight-api/fixture/seed";',
    '/* x */ import { fixture } from "@academorix/oversight-api/fixture";',
  ];
  for (const line of spellings)
    it(line, () => {
      const found = lineFindings(SCREEN, line);
      assert.equal(found.length, 1, line);
      assert.match(found[0]!, /imports an adapter/);
    });

  it("lets src/functions/backend.function.ts import them", () => {
    assert.deepEqual(
      lineFindings(
        "src/functions/backend.function.ts",
        'import("@academorix/oversight-api/fixture")',
      ),
      [],
    );
  });

  it("does not take the hooks or a look-alike name for an adapter", () => {
    for (const line of [
      'import { useMe } from "@academorix/oversight-api/react";',
      'import { fixtures } from "@academorix/oversight-api/fixtures-guide";',
      'const label = "fixture";',
    ])
      assert.deepEqual(lineFindings(SCREEN, line), [], line);
  });
});

describe("check-no-fixtures sees every deep import into the package's src/ (ACA-1622)", () => {
  for (const line of [
    'import { x } from "@academorix/oversight-api/src/fixture";',
    "import { x } from '../../../../packages/oversight/api/src/core/fixture/index.ts';",
    "const m = import(`../../packages/oversight/api/src/core/http`);",
    'vi.mock("@academorix/oversight-api/src/react");',
  ])
    it(line, () => {
      assert.ok(
        lineFindings(SCREEN, line).some((f) => /deep import/.test(f)),
        line,
      );
    });
});

describe("check-no-fixtures still reads the network rule as before", () => {
  it("finds a direct call, not a comment about one", () => {
    assert.equal(lineFindings(SCREEN, "await fetch(url);").length, 1);
    assert.deepEqual(lineFindings(SCREEN, "// never fetch(url) here"), []);
  });
});

describe("check-no-fixtures sees every spelling of the demo-grade proofs", () => {
  for (const line of [
    'import { handshakeCodeOf } from "@academorix/oversight-api/demo-proofs";',
    "export * from '@academorix/oversight-api/demo-proofs';",
    "const p = await import(`../../../packages/oversight/api/src/core/fixture/demo-proofs.ts`);",
    'const p = require("@academorix/oversight-api/demo-proofs");',
  ])
    it(line, () => {
      assert.ok(
        lineFindings(SCREEN, line).some((f) => /demo-grade proofs/.test(f)),
        line,
      );
    });

  it("lets the demo's device proofs import the entry, and main.tsx load them by import()", () => {
    assert.deepEqual(
      lineFindings(
        "src/functions/demo/device-proofs.function.ts",
        'import { handshakeCodeOf } from "@academorix/oversight-api/demo-proofs";',
      ),
      [],
    );
    assert.deepEqual(
      lineFindings("src/main.tsx", 'const proofs = await import("./demo/device-proofs");'),
      [],
    );
    assert.match(
      lineFindings(
        SCREEN,
        'import { proofs } from "@/functions/demo/device-proofs.function";',
      )[0] ?? "",
      /device proofs/,
    );
  });
});
