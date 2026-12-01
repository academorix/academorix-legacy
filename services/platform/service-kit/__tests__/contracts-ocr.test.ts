import type { OcrJob } from "@academorix/api";
import { describe, expect, it } from "vitest";

import type { OcrJobWire } from "../../../academorix/insights/ocr/src/modules/ocr/actions/endpoints.action";

/* Contract drift check for document scans (row 12.13): the wire gives every field `OcrJob` promises. */

type Provides<Wire, Contract> = [Wire] extends [Contract] ? true : false;
const provides = <T extends true>(v: T) => v;

describe("ocr wire types cover the client contract", () => {
  it("compiles", () => {
    expect([provides<Provides<OcrJobWire, OcrJob>>(true)]).toHaveLength(1);
  });
});
