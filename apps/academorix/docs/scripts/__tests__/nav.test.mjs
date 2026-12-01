// `pnpm --filter @academorix/docs test`: the navigation and wording rules of the Help canvas v3
// brand check (CTO 29 Nov 2026, ACA-2680).
//   - every section has its own pictogram from the brand set, never one another section uses
//   - registers.mdx says "Excused" and "Submit register", word for word from the catalogues, in
//     English and Arabic, and its Arabic heading is the catalogue's mobile.coach.today.takeAttendance
//   - the language and theme switchers use the field look (no button border)
//   - every product folder is a Fumadocs root folder (a tab), in every language
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// After the hooks: workspace sources (`academorix-source`) and `.ts` files resolve as the apps do.
const { PICTOGRAMS, UI_PICTOGRAMS } = await import("@academorix/brand/pictograms");
const { SECTION_ICONS } = await import("../../src/functions/nav-icons.function.ts");
const { LANGUAGE_BUTTON, SEGMENT_GROUP, SEGMENT_ITEM, SEGMENT_OFF, SEGMENT_ON } =
  await import("../../src/components/switcher-style/switcher-style.ts");

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const dirs = (dir) => readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());

/** A catalogue as key → text (packages/figentra/i18n/assets/lang/<lang>.json, however deep). */
function catalogue(lang) {
  const out = {};
  const walk = (node, prefix) => {
    for (const [k, v] of Object.entries(node)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object") walk(v, key);
      else out[key] = v;
    }
  };
  walk(
    JSON.parse(
      readFileSync(join(root, "packages/figentra/i18n/assets/lang", `${lang}.json`), "utf8"),
    ),
    "",
  );
  return out;
}

test("every section has its own pictogram from the brand set", () => {
  const sections = dirs(content).flatMap((p) => dirs(join(content, p)).map((s) => `${p}/${s}`));
  assert.ok(sections.length >= 30, `only ${sections.length} sections`);
  for (const s of sections) assert.ok(SECTION_ICONS[s], `${s} has a pictogram in lib/nav-icons.ts`);
  const used = Object.values(SECTION_ICONS);
  const repeats = used.filter((name, i) => used.indexOf(name) !== i);
  assert.deepEqual(repeats, [], "no two sections share a pictogram");
  for (const [section, name] of Object.entries(SECTION_ICONS)) {
    assert.ok(
      name in PICTOGRAMS || name in UI_PICTOGRAMS,
      `${section}: ${name} is a brand pictogram`,
    );
    assert.doesNotMatch(name, /^sport-/, `${section}: the Help Centre is sport-agnostic`);
  }
});

test("registers.mdx says Excused and Submit register, word for word from the catalogues", () => {
  const en = catalogue("en");
  const ar = catalogue("ar");
  const page = readFileSync(join(content, "academorix/attendance/registers.mdx"), "utf8");
  const arPage = readFileSync(join(content, "academorix/attendance/registers.ar.mdx"), "utf8");
  for (const key of [
    "mobile.labels.attendance.present",
    "mobile.labels.attendance.late",
    "mobile.labels.attendance.absent",
    "mobile.labels.attendance.excused",
    "mobile.attendance.submit",
  ]) {
    assert.ok(
      en[key] && page.includes(`**${en[key]}**`),
      `registers.mdx bolds "${en[key]}" (${key})`,
    );
    assert.ok(
      ar[key] && arPage.includes(`**${ar[key]}**`),
      `registers.ar.mdx bolds "${ar[key]}" (${key})`,
    );
  }
  assert.equal(en["mobile.labels.attendance.excused"], "Excused");
  assert.equal(en["mobile.attendance.submit"], "Submit register");
  // The Arabic heading is read from the catalogue, never typed by hand.
  const take = ar["mobile.coach.today.takeAttendance"];
  assert.ok(take, "the catalogue has mobile.coach.today.takeAttendance");
  assert.match(arPage, new RegExp(`^## ${take}$`, "m"));
  assert.doesNotMatch(page, /\*\*Submit\*\* the register/, "the old wording is gone");
});

test("the language and theme switchers use the field look, with no button border", () => {
  assert.match(LANGUAGE_BUTTON, /\bborder-0\b/);
  for (const classes of [LANGUAGE_BUTTON, SEGMENT_GROUP, SEGMENT_ITEM, SEGMENT_ON, SEGMENT_OFF]) {
    assert.doesNotMatch(classes, /(^|\s)border(-[sexytblr])?(-[1-9]\d*)?(\s|$)/, classes);
    assert.doesNotMatch(classes, /(^|\s)border-(fd-)?border\b/, classes);
  }
  assert.match(
    LANGUAGE_BUTTON,
    /shadow-\[inset_0_0_0_1px_var\(--field-border\)\]/,
    "one inset field edge",
  );
});

test("every product folder is a Fumadocs root folder (one tab), in every language", () => {
  for (const product of dirs(content)) {
    for (const file of readdirSync(join(content, product)).filter((f) =>
      /^meta(\.\w+)?\.json$/.test(f),
    )) {
      const meta = JSON.parse(readFileSync(join(content, product, file), "utf8"));
      assert.equal(meta.root, true, `${product}/${file} is a root folder`);
    }
  }
});
