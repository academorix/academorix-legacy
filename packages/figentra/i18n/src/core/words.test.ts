import { BUSINESS_TYPES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import ar from "../../locales/ar.json";
import en from "../../locales/en.json";
import ru from "../../locales/ru.json";

// The console translates the English words the server and registry send (`word()` in
// apps/console/src/lib/i18n.tsx) by `console.word.<slug>`: every default word needs a key.
const slug = (w: string) => w.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");

describe("console.word catalog", () => {
  const words = new Set(
    Object.values(BUSINESS_TYPES).flatMap((b) => Object.values(b.terminology)),
  );
  it.each([...words])("has %s in en, ar and ru", (w) => {
    const key = `console.word.${slug(w)}`;
    for (const c of [en, ar, ru] as Record<string, string>[]) expect(c[key]).toBeTruthy();
  });
});
