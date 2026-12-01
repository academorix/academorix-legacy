// Academorix file contract:
// Purpose: proves the app header tool picks only authored source files without a header and writes the header above a "use client" directive without touching the rest.
// Boundary: a throwaway app folder under the OS temp directory; never reads a real app.
// Runtime: node
// Governing contract: Stackra ADR 0007
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  filesNeedingHeader,
  withAppHeader,
} from "../../src/core/scripts/deploy/app-headers.script.mjs";

test("only authored source files without a header are chosen", () => {
  const dir = mkdtempSync(join(tmpdir(), "app-headers-"));
  const put = (rel, text) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  try {
    put("app/page.tsx", '"use client";\nexport default () => 1;\n');
    put("next.config.mjs", "export default {};\n");
    put("lib/done.ts", "// Academorix file contract:\nexport {};\n");
    put("lib/__tests__/a.test.mjs", "export {};\n");
    put("lib/b.test.ts", "export {};\n");
    put("next-env.d.ts", "export {};\n");
    put("public/x.ts", "export {};\n");
    put("content/y.ts", "export {};\n");
    put(".next/z.ts", "export {};\n");
    assert.deepEqual(filesNeedingHeader(dir), ["app/page.tsx", "next.config.mjs"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the header sits above a use client directive, runtime follows the extension, and the purpose comes from the file's own comment", () => {
  const out = withAppHeader('"use client";\nexport default () => 1;\n', "app/page.tsx");
  assert.match(
    out,
    /^\/\/ Academorix file contract:\n\/\/ Purpose: [^\n]+\n\/\/ Boundary: [^\n]+\n\/\/ Runtime: isomorphic\n/,
  );
  assert.ok(out.endsWith('\n\n"use client";\nexport default () => 1;\n'));
  assert.match(
    withAppHeader(
      "// Edge helpers of the help centre Worker.\nexport const x = 1;\n",
      "lib/edge.mjs",
    ),
    /Purpose: Edge helpers of the help centre Worker\.\n[\s\S]*Runtime: node/,
  );
});

test("a Python file gets a # header below its shebang", () => {
  const out = withAppHeader(
    "#!/usr/bin/env python3\n# Builds the investor site.\nprint(1)\n",
    "deck/tools/investor-site.py",
  );
  assert.ok(
    out.startsWith(
      "#!/usr/bin/env python3\n# Academorix file contract:\n# Purpose: Builds the investor site.\n",
    ),
  );
  assert.ok(!out.includes("//"));
});
