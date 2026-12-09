import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { dataRegion, dataRegionHosting, hostedDataRegion } from "@academorix/domain";

/*
 * ACA-3137 wave h2: on interim EU hosting the console's "data hosted in" lines follow the region the
 * backend runs in (`GET /signup/data-regions` `cellInterim`), never Doha: the settings row, the
 * workspace switcher, the organisation pages (all through `DataRegionHostingLabel` / `useHostedRegion`)
 * and the sign-up region card. Without `cellInterim` everything reads the registry as before.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

test("the hosted place for the cell's region follows cellInterim; nothing changes without it", () => {
  const uae = dataRegion("uae")!;
  assert.equal(hostedDataRegion("uae", null), uae);
  assert.equal(hostedDataRegion("uae", undefined), uae);
  assert.equal(
    dataRegionHosting(hostedDataRegion("uae", "eu-milan")!, "en")?.name,
    "Helsinki, Finland",
  );
  // ACA-3982 wave r6: the unsigned entry (eu-paris) is refused: the registry's own region, unchanged
  assert.equal(hostedDataRegion("uae", "eu-paris"), uae);
  assert.equal(
    dataRegionHosting(hostedDataRegion("uae", "eu-milan")!, "en")?.stored,
    "Data stored in Helsinki, Finland",
  );
  assert.equal(
    dataRegionHosting(hostedDataRegion("uae", "eu-milan")!, "ar")?.name,
    "هلسنكي، فنلندا",
  );
  // the region's own name and country (where the academy operates) never change
  assert.equal(hostedDataRegion("uae", "eu-milan")!.country, uae.country);
  assert.deepEqual(hostedDataRegion("uae", "eu-milan")!.name, uae.name);
});

test("every console 'data hosted in' line reads the hosted region", () => {
  const label = read("../data-region.tsx");
  assert.match(label, /export function useHostedRegion\(region: DataRegion \| undefined\)/);
  assert.match(label, /useSignupDataRegions\(\)\.data/);
  assert.match(label, /cell\.cellRegion !== region\.id\) return region;/);
  assert.match(label, /dataRegionHosting\(useHostedRegion\(region\), locale\)/);
  const privacy = read("../../dashboard/settings/privacy-cards.tsx");
  assert.match(privacy, /const hosted = useHostedRegion\(region\);/);
  assert.match(privacy, /dataRegionHosting\(hosted, locale\)/);
  const choice = read("../../signup/region-choice.tsx");
  assert.match(choice, /hostedDataRegion\(r\.id, cellInterim\)/);
  const step = read("../../signup/academy-step.tsx");
  assert.match(step, /cellInterim=\{regions\.cellInterim\}/);
});
