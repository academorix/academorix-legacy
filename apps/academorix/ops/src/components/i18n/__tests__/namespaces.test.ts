/**
 * The ops console's moved locale namespaces reach its catalogue (ACA-3070, ACA-3996).
 *
 * The description of the operator-only platform setting `video.metering.cloudRunMicrosPerHour` lives
 * in the ops `settings.video` namespace. The ops platform settings screen draws it by its old dotted
 * key (`t.dynamic(meta.description, "")`), so English must carry it under that key, or the "CPU job
 * rate" row loses its description in every language.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { withOpsEnglish } from "../namespaces.ts";

const METERING = "setting.video.metering.cloudRunMicrosPerHour.description";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("withOpsEnglish", () => {
  it("holds the CPU job rate description under its old dotted key", () => {
    const en = withOpsEnglish({});
    assert.ok(en[METERING], "the CPU job rate row has a description");
    assert.match(en[METERING] ?? "", /Milan, waiting for capacity/);
    assert.doesNotMatch(en[METERING] ?? "", /\bDoha\b|me-central1/);
  });

  it("keeps the flat catalogue's words beside the namespaces'", () => {
    const en = withOpsEnglish({ "ops.example": "Example" });
    assert.equal(en["ops.example"], "Example");
    assert.ok(en["ops.video.runs.runner.waiting"], "the video.ops words are there too");
  });

  it("names the key the platform setting declares as its description", () => {
    const definitions = read(
      "../../../../../../../services/vision/video-analysis/src/modules/skills_challenges/functions/settings-definitions.function.ts",
    );
    assert.ok(definitions.includes(`description: "${METERING}"`));
  });

  it("is declared for the ops surface and its words live under the ops app", () => {
    const declaration = read("../../../modules/settings/settings.video.locale.ts");
    assert.match(declaration, /surfaces: \["ops"\]/);
    assert.match(declaration, /movedFrom: "setting\.video\.metering"/);
    assert.ok(
      existsSync(new URL("../../../../assets/lang/en/settings.video.json", import.meta.url)),
    );
    const consoleCopy = new URL(
      "../../../../../console/assets/lang/en/settings.video.json",
      import.meta.url,
    );
    assert.equal(existsSync(consoleCopy), false, "no copy in the console, which never draws it");
  });
});
