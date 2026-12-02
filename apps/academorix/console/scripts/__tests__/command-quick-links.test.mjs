#!/usr/bin/env node
/* Backlog S1 / S2: the command center finds actions and sub-pages, not only records. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ALWAYS_MATCH,
  IMPORT_LINKS,
  JOBS_LINK,
  SETTINGS_SUBPAGE_LINKS,
  matchesInput,
} from "../../src/components/platform/command-center/quick-links.ts";

const router = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
const en = JSON.parse(
  readFileSync(
    new URL("../../../../../packages/figentra/i18n/assets/lang/en.json", import.meta.url),
    "utf8",
  ),
);

test("every word typed must match, in any order, ignoring case and accents", () => {
  const row = "People Import athletes import upload csv excel spreadsheet players";
  assert.equal(matchesInput(row, "import"), true);
  assert.equal(matchesInput(row, "Import Athletes"), true);
  assert.equal(matchesInput(row, "athletes import"), true);
  assert.equal(matchesInput(row, "  csv  "), true);
  assert.equal(matchesInput(row, "import invoices"), false);
  assert.equal(matchesInput("Événements", "evenement"), true);
  assert.equal(matchesInput(row, ""), true);
});

test("server hits always match", () => {
  assert.equal(matchesInput(`${ALWAYS_MATCH}Amira Haddad`, "zzz"), true);
});

test("typing import finds every import; typing payments or pay finds Academorix Pay", () => {
  const text = (l) => `${en[l.titleKey]} ${l.keywords.join(" ")}`;
  for (const l of IMPORT_LINKS) assert.equal(matchesInput(text(l), "import"), true, l.id);
  const pay = SETTINGS_SUBPAGE_LINKS.find((l) => l.id === "settings.pay");
  for (const q of ["payments", "academorix pay", "stripe", "payouts"])
    assert.equal(matchesInput(text(pay), q), true, q);
});

test("each link has a unique id, a real title and a route that exists", () => {
  const all = [...IMPORT_LINKS, ...SETTINGS_SUBPAGE_LINKS];
  assert.equal(new Set(all.map((l) => l.id)).size, all.length);
  for (const l of all) {
    assert.equal(typeof en[l.titleKey], "string", l.titleKey);
    const leaf = l.href.split("/").pop();
    assert.ok(router.includes(`path: "${leaf}"`), `${l.href} is not routed`);
  }
});

test("typing jobs, exports or running finds the jobs centre (V2)", () => {
  const text = `${en[JOBS_LINK.titleKey]} ${en[JOBS_LINK.hintKey]} ${JOBS_LINK.keywords.join(" ")}`;
  for (const q of ["jobs", "exports", "running", "imports", "downloads", "background"])
    assert.equal(matchesInput(text, q), true, q);
  assert.equal(typeof en[JOBS_LINK.titleKey], "string");
  assert.equal(typeof en[JOBS_LINK.hintKey], "string");
  assert.ok(![...IMPORT_LINKS, ...SETTINGS_SUBPAGE_LINKS].some((l) => l.id === JOBS_LINK.id));
});
