import { typeModulesAddable } from "@academorix/api";
import { BUSINESS_TYPES } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  readType,
  TYPE_UNKNOWN_CODE,
  typeAnswers,
  typeVerdict,
  type AcademyType,
  type FailOpenSink,
} from "../type-gate";

/*
 * The business-type gate fails open on an unknown type (FIG-88, 28 Nov; ACA-2583), and says so:
 * every decision taken without a type writes one `module_type_unknown` line carrying the module
 * key, the reason and the academy id. A known type decides by its rule and writes nothing. The
 * types are picked from the catalogue by what they leave out, so a catalogue change moves the
 * picks, not the rules under test.
 */

const TENANT = "ten_typegate";

function typeWhere(want: (businessType: string) => boolean): string {
  const t = Object.keys(BUSINESS_TYPES).find(want);
  if (!t) throw new Error("the catalogue has no business type for this case");
  return t;
}
const keepsMedical = typeWhere((t) => !typeModulesAddable(t).includes("medical"));
const leavesOutMedical = typeWhere((t) => typeModulesAddable(t).includes("medical"));

function watch() {
  const log = vi.fn<FailOpenSink["log"]>();
  return { sink: { log }, log };
}

class TenancyDown extends Error {
  override name = "TenancyDown";
}

describe("typeAnswers: the fail-open path is reported", () => {
  it("no academy row: lets the module in, one line labelled no_row", async () => {
    const { sink, log } = watch();
    const gate = typeAnswers(async () => null, sink);
    expect(await gate.moduleOn("medical", TENANT)).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({
      code: TYPE_UNKNOWN_CODE,
      module: "medical",
      reason: "no_row",
      tenantId: TENANT,
    });
  });

  it("tenancy unreachable: lets the module in, labelled tenancy_error with the error's name", async () => {
    const { sink, log } = watch();
    const read = vi.fn(async (): Promise<AcademyType | null> => {
      throw new TenancyDown("tenancy is down");
    });
    const gate = typeAnswers(read, sink);
    expect(await gate.moduleOn("frontDesk", TENANT)).toBe(true);
    expect(log).toHaveBeenCalledWith({
      code: TYPE_UNKNOWN_CODE,
      module: "frontDesk",
      reason: "tenancy_error",
      tenantId: TENANT,
      error: "TenancyDown",
    });
    // Not cached: the next call asks tenancy again, and is reported again.
    expect(await gate.moduleOn("frontDesk", TENANT)).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("no academy row is kept like a type, and every decision on it is still reported", async () => {
    const { sink, log } = watch();
    const read = vi.fn(async (): Promise<AcademyType | null> => null);
    const gate = typeAnswers(read, sink);
    await gate.moduleOn("medical", TENANT);
    await gate.moduleOn("medicalRecords", TENANT);
    expect(read).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([
      [{ code: TYPE_UNKNOWN_CODE, module: "medical", reason: "no_row", tenantId: TENANT }],
      [{ code: TYPE_UNKNOWN_CODE, module: "medicalRecords", reason: "no_row", tenantId: TENANT }],
    ]);
  });
});

describe("typeAnswers: a known type reports nothing", () => {
  it("a type that keeps the module lets it in, with no line", async () => {
    const { sink, log } = watch();
    const gate = typeAnswers(async () => ({ businessType: keepsMedical, added: [] }), sink);
    expect(await gate.moduleOn("medical", TENANT)).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });

  it("a type that leaves the module out refuses it, with no line", async () => {
    const { sink, log } = watch();
    const gate = typeAnswers(async () => ({ businessType: leavesOutMedical, added: [] }), sink);
    expect(await gate.moduleOn("medical", TENANT)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it("a module an operator added to the type lets it in, with no line", async () => {
    const { sink, log } = watch();
    const gate = typeAnswers(
      async () => ({ businessType: leavesOutMedical, added: ["medical"] }),
      sink,
    );
    expect(await gate.moduleOn("medical", TENANT)).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("readType and typeVerdict (config's moduleFlag path)", () => {
  it("readType tells no academy row apart from tenancy unreachable", async () => {
    expect(await readType(async () => null, TENANT)).toEqual({ known: false, reason: "no_row" });
    expect(
      await readType(async () => {
        throw new TenancyDown("down");
      }, TENANT),
    ).toEqual({ known: false, reason: "tenancy_error", error: "TenancyDown" });
    expect(await readType(async () => ({ businessType: keepsMedical, added: [] }), TENANT)).toEqual(
      { known: true, type: { businessType: keepsMedical, added: [] } },
    );
  });

  it("typeVerdict reports an unknown type once and a known one never", () => {
    const { sink, log } = watch();
    expect(
      typeVerdict(
        { known: false, reason: "tenancy_error", error: "Error" },
        "medical",
        TENANT,
        sink,
      ),
    ).toBe(true);
    expect(log).toHaveBeenCalledWith({
      code: TYPE_UNKNOWN_CODE,
      module: "medical",
      reason: "tenancy_error",
      tenantId: TENANT,
      error: "Error",
    });
    expect(
      typeVerdict(
        { known: true, type: { businessType: leavesOutMedical, added: [] } },
        "medical",
        TENANT,
        sink,
      ),
    ).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
