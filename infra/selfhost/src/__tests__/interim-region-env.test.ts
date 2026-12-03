// Purpose: the production-selfhost app container is told its region (ACA-3137, interim EU hosting): academorix-up
// passes ACADEMORIX_SELFHOST_REGION="$REGION" (the stack's region) and the backend reads the same name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), "utf8");

test("academorix-up runs the app with the stack's region in ACADEMORIX_SELFHOST_REGION", () => {
  const stack = read("../app-stack.ts");
  assert.match(stack, /export const SELFHOST_REGION_ENV = "ACADEMORIX_SELFHOST_REGION";/);
  // the shell's $REGION (set at the top of academorix-up from the stack's region), quoted
  assert.match(
    stack,
    /docker run -d --name academorix-app [^`]*-e \$\{SELFHOST_REGION_ENV\}="\$REGION" [^`]*"\$REPO:\$TAG"`/,
  );
  assert.match(stack, /`REGION=\$\{REGION\}`/);
});

test("the backend reads the same variable name", () => {
  const kit = read("../../../../services/platform/service-kit/selfhost-region.ts");
  assert.match(kit, /export const SELFHOST_REGION_ENV = "ACADEMORIX_SELFHOST_REGION";/);
  assert.match(kit, /process\.env\[SELFHOST_REGION_ENV\]/);
});
