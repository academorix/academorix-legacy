import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Row 15.19 / spec 057 V.12: Branding embeds the appearance "icon" group (picker + lock).
test("branding page embeds the app icon card", () => {
  const url = new URL("../../src/components/dashboard/settings/branding-page.tsx", import.meta.url);
  assert.match(
    readFileSync(url, "utf8"),
    /<FrameworkCards groups=\{\["icon"\]\} page="appearance" scope="tenant" \/>/,
  );
});
