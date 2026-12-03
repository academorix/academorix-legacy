import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { ERROR_CODES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import * as rule from "../residency-interim-rule";

/*
 * Interim EU hosting (ACA-3137 wave h2): imports are ALLOWED with `residency.interimEu` on. The owner
 * signed the interim EU package (3 Dec 2026, FIG-88) and allows real academy data (the Oryx import
 * included) into EU production, so the import refusal wave h1 added is gone: no importer reads the
 * interim flag or calls a residency gate, service-kit offers no refusal, and the error code is gone.
 * With the flag on (or the cell in Milan / Paris) every importer therefore runs exactly as anywhere
 * else; what it does is the endpoint suites' (Encore, a database).
 *
 * Source only, plain Vitest. The planted cases at the end prove the check still bites.
 */

/** The import endpoints wave h1 had gated: file (from services/), name. */
const IMPORTERS: readonly { readonly file: string; readonly endpoint: string }[] = [
  {
    file: "academorix/people/src/modules/athletes/actions/athletes.action.ts",
    endpoint: "importAthletes",
  },
  {
    file: "academorix/people/src/modules/guardians/actions/guardians-import.action.ts",
    endpoint: "importGuardians",
  },
  {
    file: "platform/iam/src/modules/staff_invites/actions/staff-import.action.ts",
    endpoint: "importStaffInvites",
  },
  {
    file: "platform/tenancy/src/modules/teams/actions/teams-import.action.ts",
    endpoint: "importTeams",
  },
  {
    file: "pay/commerce/src/modules/commerce/actions/api-opening-balances.action.ts",
    endpoint: "importOpeningBalances",
  },
  {
    file: "competitions/competition/src/modules/competition/actions/past-matches-import.action.ts",
    endpoint: "importPastMatches",
  },
  {
    file: "academorix/attendance/src/modules/attendance/actions/history-import.action.ts",
    endpoint: "importAttendanceHistory",
  },
  {
    file: "academorix/scheduling/src/modules/scheduling/actions/history-import.action.ts",
    endpoint: "importSessionHistory",
  },
  {
    file: "academorix/marketing/src/modules/consent/actions/imports.action.ts",
    endpoint: "importContacts",
  },
];

const SERVICES = resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(join(SERVICES, file), "utf8");

/** What would gate an import on interim hosting: the old helper, the flag, the module, the code. */
const GATE =
  /assertRealDataImportAllowed|realDataImportRefusal|RESIDENCY_INTERIM_EU_FLAG|residency\.interimEu|residency-interim|residency_interim_import_refused/;

/** Why `src` would hold an import back on interim hosting; null when it runs as anywhere else. */
function interimGateIn(src: string): string | null {
  const m = GATE.exec(src);
  return m ? m[0] : null;
}

describe("imports run with residency.interimEu on", () => {
  for (const { file, endpoint } of IMPORTERS)
    it(`${endpoint} is still an endpoint and reads no interim gate`, () => {
      const src = read(file);
      expect(src).toMatch(new RegExp(`export const ${endpoint}\\s*=\\s*api\\(`));
      expect(interimGateIn(src)).toBeNull();
    });

  it("service-kit offers no import refusal any more", () => {
    expect(Object.keys(rule).sort()).toEqual(
      ["RESIDENCY_INTERIM_EU_FLAG", "logInterimOnce", "residencyRuleOn"].sort(),
    );
    const helper = read("platform/service-kit/residency-interim.ts");
    expect(helper).not.toMatch(/assertRealDataImportAllowed|realDataImportRefusal|coded\./);
  });

  it("the refusal's error code is gone", () => {
    expect((ERROR_CODES as readonly string[]).includes("residency_interim_import_refused")).toBe(
      false,
    );
  });
});

describe("the check bites (planted sources)", () => {
  it("finds the old gate, the flag key and the code", () => {
    expect(interimGateIn("await assertRealDataImportAllowed(() => x);")).toBe(
      "assertRealDataImportAllowed",
    );
    expect(interimGateIn('config.platformCapabilityFlag({ key: "residency.interimEu" })')).toBe(
      "residency.interimEu",
    );
    expect(interimGateIn('import { x } from "#lib/residency-interim";')).toBe("residency-interim");
    expect(
      interimGateIn('throw coded.failedPrecondition("residency_interim_import_refused", m)'),
    ).toBe("residency_interim_import_refused");
  });

  it("passes an importer that names no gate", () => {
    expect(
      interimGateIn("export const importX = api({}, async () => guard(async () => {}));"),
    ).toBeNull();
  });
});
