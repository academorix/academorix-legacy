import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import {
  ALLOW,
  KINDS,
  allowedBy,
  hexLiterals,
  scan,
  stripComments,
} from "../../src/core/scripts/check/console-hex-check.script.mjs";

describe("console-hex-check (ACA-167)", () => {
  it("finds 3, 4, 6 and 8 digit hex colours with their line", () => {
    const src = [
      'const a = "#fff";',
      "const b = 'bg-[#0E7C66]';",
      "const c = `#0000`; const d = '#11223344';",
    ].join("\n");
    assert.deepEqual(hexLiterals(src), [
      { hex: "#fff", line: 1 },
      { hex: "#0E7C66", line: 2 },
      { hex: "#0000", line: 3 },
      { hex: "#11223344", line: 3 },
    ]);
  });

  it("ignores comments, entities, ids and lengths that are not colours", () => {
    const src = [
      "// feedback #185: update depth",
      "/* #828 session funding */",
      'const url = "https://x.test/#abc"; // a #fff note',
      'const ent = "&#123;"; const anchor = "#section"; const five = "#12345";',
      'const id = "#ab-c";',
    ].join("\n");
    assert.deepEqual(hexLiterals(src), []);
    assert.equal(stripComments("a // b\nc").split("\n").length, 2);
  });

  it("the allow-list holds only the four kinds", () => {
    for (const [p, kind] of Object.entries(ALLOW)) assert.ok(KINDS.includes(kind), `${p}: ${kind}`);
    assert.equal(
      allowedBy("components/studio/pitch/realistic-paint.ts")?.kind,
      "studio canvas paint",
    );
    assert.equal(allowedBy("components/auth/social-icons.tsx")?.kind, "social icon");
    assert.equal(allowedBy("components/dashboard/overview-view.tsx"), null);
  });

  it("fails a file outside the allow-list and passes one on it", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hex-check-"));
    const src = path.join(root, "apps/academorix/console/src/components");
    fs.mkdirSync(path.join(src, "studio"), { recursive: true });
    fs.mkdirSync(path.join(src, "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(src, "studio/paint.ts"), 'export const LINE = "#ffffff";\n');
    fs.writeFileSync(path.join(src, "dashboard/card.tsx"), '\nconst c = "text-[#333]";\n');
    fs.writeFileSync(path.join(src, "dashboard/card.test.ts"), 'const c = "#333";\n');
    assert.deepEqual(scan(root), [
      { file: "apps/academorix/console/src/components/dashboard/card.tsx", hex: "#333", line: 2 },
    ]);
  });
});
