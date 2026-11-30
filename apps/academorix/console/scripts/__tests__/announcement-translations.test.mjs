import { strict as assert } from "assert";
import {
  cleanTranslations,
  translationStatus,
  includedLocales,
} from "../../src/components/dashboard/notifications/announcement-translations.ts";

console.log("Testing announcement translations helpers...\n");

// Test translationStatus
{
  console.log("translationStatus:");

  // Empty cases
  assert.equal(translationStatus({ title: "", body: "" }), "empty");
  assert.equal(translationStatus({ title: "   ", body: "  " }), "empty");
  assert.equal(translationStatus({ title: "\t\n", body: "\n\t" }), "empty");
  console.log("  ✓ empty: both blank or whitespace-only");

  // Partial cases
  assert.equal(translationStatus({ title: "Hello", body: "" }), "partial");
  assert.equal(translationStatus({ title: "Hello", body: "   " }), "partial");
  assert.equal(translationStatus({ title: "", body: "World" }), "partial");
  assert.equal(translationStatus({ title: "  ", body: "World" }), "partial");
  console.log("  ✓ partial: only one field has content");

  // Complete cases
  assert.equal(translationStatus({ title: "Hello", body: "World" }), "complete");
  assert.equal(translationStatus({ title: "  Hello  ", body: "  World  " }), "complete");
  console.log("  ✓ complete: both fields have content");

  console.log();
}

// Test cleanTranslations
{
  console.log("cleanTranslations:");

  // Empty input returns undefined
  assert.equal(cleanTranslations({}), undefined);
  assert.equal(cleanTranslations({ ar: { title: "", body: "" } }), undefined);
  assert.equal(cleanTranslations({ ar: { title: "  ", body: "\n" } }), undefined);
  console.log("  ✓ returns undefined when all locales are empty");

  // Partial translations are excluded
  const partial = cleanTranslations({
    ar: { title: "Arabic", body: "" },
    ru: { title: "Russian", body: "   " },
  });
  assert.equal(partial, undefined);
  console.log("  ✓ excludes partial translations");

  // Complete translations are trimmed and included
  const mixed = cleanTranslations({
    ar: { title: "  Arabic Title  ", body: "  Arabic Body  " },
    ru: { title: "Russian", body: "" },
  });
  assert.deepEqual(mixed, {
    ar: { title: "Arabic Title", body: "Arabic Body" },
  });
  console.log("  ✓ includes only complete translations, trimmed");

  // Both complete
  const both = cleanTranslations({
    ar: { title: "Arabic", body: "Content" },
    ru: { title: "Russian", body: "Content" },
  });
  assert.deepEqual(both, {
    ar: { title: "Arabic", body: "Content" },
    ru: { title: "Russian", body: "Content" },
  });
  console.log("  ✓ includes multiple locales");

  // Whitespace-only counts as empty
  const whitespace = cleanTranslations({
    ar: { title: "   ", body: "   " },
  });
  assert.equal(whitespace, undefined);
  console.log("  ✓ whitespace-only counts as empty");

  console.log();
}

// Test includedLocales
{
  console.log("includedLocales:");

  // Empty
  assert.deepEqual(includedLocales({}), []);
  console.log("  ✓ empty when no translations");

  // Partial only
  assert.deepEqual(
    includedLocales({
      ar: { title: "Arabic", body: "" },
    }),
    [],
  );
  console.log("  ✓ empty when only partial translations");

  // One complete
  assert.deepEqual(
    includedLocales({
      ar: { title: "Arabic", body: "Content" },
      ru: { title: "", body: "" },
    }),
    ["ar"],
  );
  console.log("  ✓ returns complete locale");

  // Both complete
  assert.deepEqual(
    includedLocales({
      ar: { title: "Arabic", body: "Content" },
      ru: { title: "Russian", body: "Content" },
    }),
    ["ar", "ru"],
  );
  console.log("  ✓ returns multiple complete locales");

  console.log();
}

console.log("All tests passed! ✓");
