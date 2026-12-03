import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { ResidencyWords } from "@academorix/domain";

import { interimBanner, interimBannerText } from "../interim-banner.function.ts";

const KEY = "residency.interimEu";
const row = (d: boolean, o: boolean | null) => ({ key: KEY, default: d, override: o });
const words = (locale: string): ResidencyWords =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../../../packages/academorix/domain/assets/lang/${locale}/residency.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  ) as ResidencyWords;
const en = words("en");
const ar = words("ar");

test("no banner before the flag list is read, or while the flag is off", () => {
  assert.equal(interimBanner(undefined, "eu-milan"), null);
  assert.equal(interimBanner([], "eu-milan"), null);
  assert.equal(interimBanner([row(false, null)], "eu-milan"), null);
  assert.equal(interimBanner([row(false, false)], "eu-milan"), null);
  assert.equal(interimBanner([{ key: "other", default: true, override: true }], "eu-milan"), null);
});

test("the banner shows when the host rule holds the flag on, or an operator stored it ON", () => {
  assert.equal(interimBanner([row(true, null)], "eu-milan")?.running?.key, "eu-milan");
  // a stored OFF does not turn it off where the host rule holds it (config forces it on)
  assert.equal(interimBanner([row(true, false)], "eu-milan")?.running?.key, "eu-milan");
  // ACA-3982 wave r6: the unsigned entry is never the running place (the banner names none)
  assert.equal(interimBanner([row(false, true)], "eu-paris")?.running, null);
});

test("the text follows the running region, neutral, from the residency namespace", () => {
  const milan = interimBanner([row(true, null)], "eu-milan")!;
  const paris = interimBanner([row(true, null)], "eu-paris")!;
  assert.equal(interimBannerText(milan, en, en), "Interim EU hosting (Milan, eu-south-1)");
  // ACA-3982 wave r6: never Paris (unsigned); the unplaced line
  assert.equal(interimBannerText(paris, en, en), "Interim EU hosting");
  assert.equal(
    interimBannerText(milan, ar, en),
    "استضافة مؤقتة في الاتحاد الأوروبي (ميلانو، eu-south-1)",
  );
  // a language without the namespace yet: English
  assert.equal(interimBannerText(milan, undefined, en), "Interim EU hosting (Milan, eu-south-1)");
  for (const t of [interimBannerText(milan, en, en), interimBannerText(paris, en, en)])
    assert.doesNotMatch(t, /real|child|import|until|sign|INTERIM EU HOSTING/);
});

test("the flag stored ON where no interim region runs names no place", () => {
  const stored = interimBanner([row(false, true)], null)!;
  assert.equal(stored.running, null);
  assert.equal(interimBannerText(stored, en, en), "Interim EU hosting");
  assert.equal(interimBanner([row(false, true)], "eu-interim")?.running, null);
});
