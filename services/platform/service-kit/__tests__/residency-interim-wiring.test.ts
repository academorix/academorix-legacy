import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026), the wiring: every Oryx /
 * real-data import endpoint calls `assertRealDataImportAllowed` (./residency-interim.ts) as its first
 * awaited step, right after it names the caller and before anything is read or written, with the
 * calling service's own read of `residency.interimEu`. The pure rule and the helper have their own
 * tests (residency-interim-rule.test.ts, residency-interim.test.ts); this one fails when an importer
 * drops the call, moves it after a read or write, or reads another flag. The refusal through each
 * endpoint (Encore, a database) stays with the endpoint suites.
 *
 * Source only, plain Vitest. The planted cases at the end prove the check still bites.
 */

/** Each import endpoint that brings a migrating academy's real data in: file (from services/), name. */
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

const ROOT = resolve(__dirname, "../../..");

/** The gate call, reading the interim flag through the service's own config client. */
const GATE_CALL =
  /^await assertRealDataImportAllowed\(\s*\(\)\s*=>\s*config\.platformCapabilityFlag\(\{\s*key:\s*RESIDENCY_INTERIM_EU_FLAG\s*\}\),?\s*\);/;

/** What may come before the gate in the handler: `guard(async () => {` and naming the caller. */
const BEFORE_GATE = /^guard\(async \(\) => \{\s*const a = (?:tenantCaller|me)\(\);$/;

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** The problems with `endpoint`'s gate in `src`; empty when it is wired as required. */
function gateProblems(src: string, endpoint: string): string[] {
  const problems: string[] = [];
  if (
    !/import\s*\{[^}]*\bassertRealDataImportAllowed\b[^}]*\bRESIDENCY_INTERIM_EU_FLAG\b[^}]*\}\s*from\s*"#lib\/residency-interim";/.test(
      src,
    )
  )
    problems.push("does not import assertRealDataImportAllowed + RESIDENCY_INTERIM_EU_FLAG");
  if (!/import\s*\{[^}]*\bconfig\b[^}]*\}\s*from\s*"~encore\/clients";/.test(src))
    problems.push("does not import the config client");

  const start = src.indexOf(`export const ${endpoint} = api(`);
  if (start < 0) return [...problems, `no endpoint ${endpoint}`];
  const next = src.indexOf("\nexport ", start + 1);
  const decl = stripComments(src.slice(start, next < 0 ? undefined : next));
  const handler = decl.indexOf("async (");
  const arrow = handler < 0 ? -1 : decl.indexOf("=>", handler);
  if (arrow < 0) return [...problems, "no async handler"];
  const body = decl.slice(arrow + 2);
  const gateAt = body.indexOf("await assertRealDataImportAllowed(");
  if (gateAt < 0) return [...problems, "never calls assertRealDataImportAllowed"];
  if (!GATE_CALL.test(body.slice(gateAt)))
    problems.push("does not read residency.interimEu through config.platformCapabilityFlag");
  const before = body.slice(0, gateAt).replace(/\s+/g, " ").trim();
  if (!BEFORE_GATE.test(before))
    problems.push(`reads, writes or checks something before the gate: "${before}"`);
  return problems;
}

describe("every Oryx / real-data importer refuses first while interim EU hosting is on", () => {
  it.each(IMPORTERS)("$endpoint", ({ file, endpoint }) => {
    const src = readFileSync(join(ROOT, file), "utf8");
    expect(gateProblems(src, endpoint)).toEqual([]);
  });

  it("lists nine importers, each once", () => {
    expect(new Set(IMPORTERS.map((i) => i.endpoint)).size).toBe(9);
  });
});

describe("the wiring check bites (planted sources)", () => {
  const head = `import { config } from "~encore/clients";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";
`;
  const wired = `${head}
export const importThings = api(
  { expose: true, auth: true, method: "POST", path: "/things/import" },
  async (req: Req): Promise<Res> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: the gate.
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("things", a.tenantID);
      return write(req);
    }),
);
`;

  it("accepts the gate first", () => {
    expect(gateProblems(wired, "importThings")).toEqual([]);
  });

  it("refuses a dropped call", () => {
    const src = wired.replace(/await assertRealDataImportAllowed\([\s\S]*?\n {6}\);\n/, "");
    expect(gateProblems(src, "importThings")).toContain("never calls assertRealDataImportAllowed");
  });

  it("refuses work awaited before the gate", () => {
    const src = wired.replace(
      "const a = tenantCaller();\n",
      'const a = tenantCaller();\n      await gate.requireModule("things", a.tenantID);\n',
    );
    expect(gateProblems(src, "importThings").join()).toMatch(/before the gate/);
  });

  it("refuses another flag", () => {
    const src = wired.replace("key: RESIDENCY_INTERIM_EU_FLAG", 'key: "some.other"');
    expect(gateProblems(src, "importThings")).toContain(
      "does not read residency.interimEu through config.platformCapabilityFlag",
    );
  });

  it("refuses a missing import", () => {
    const src = wired.replace(/^import \{ assert.*\n/m, "");
    expect(gateProblems(src, "importThings")).toContain(
      "does not import assertRealDataImportAllowed + RESIDENCY_INTERIM_EU_FLAG",
    );
  });
});
