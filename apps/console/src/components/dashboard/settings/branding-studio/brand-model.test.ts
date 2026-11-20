import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CustomDomainView, WalletPass } from "@academorix/api";
import { EMPTY_TENANT_THEME, type TenantThemeInput } from "@academorix/theming";

import {
  coverageOf,
  domainRows,
  holderInitials,
  kitProgress,
  kitRows,
  passSummary,
  whiteLabelRows,
} from "./brand-model";

const theme = (patch: Partial<TenantThemeInput>): TenantThemeInput => ({
  ...EMPTY_TENANT_THEME,
  ...patch,
});

const domain = (patch: Partial<CustomDomainView>): CustomDomainView =>
  ({
    id: "dom_1",
    hostname: "club.example.com",
    purpose: "console",
    stage: "added",
    lastProblem: null,
    certificateProblem: null,
    records: [],
    ...patch,
  }) as unknown as CustomDomainView;

const pass = (patch: Partial<WalletPass>): WalletPass => ({
  id: "wp_1",
  kind: "membership",
  subjectId: "ath_1",
  status: "active",
  createdAt: "2026-11-01T10:00:00Z",
  revokedAt: null,
  ...patch,
});

describe("kit", () => {
  it("lists every part and reports what the academy set", () => {
    const rows = kitRows(theme({ primary: "#0e7c66", logo: { light: "fil_abcdef", dark: null } }));
    assert.equal(rows.length, 8);
    assert.deepEqual(kitProgress(rows), { set: 2, of: 6 });
    assert.deepEqual(kitProgress(kitRows(EMPTY_TENANT_THEME)), { set: 0, of: 6 });
  });

  it("counts the parts a surface reads", () => {
    const rows = kitRows(theme({ primary: "#0e7c66" }));
    assert.deepEqual(coverageOf("emails", rows), { set: 1, of: 3 });
    assert.deepEqual(coverageOf("passes", rows), { set: 1, of: 3 });
  });
});

describe("domains", () => {
  it("maps stages to chips and surfaces what is wrong", () => {
    const rows = domainRows([
      domain({ id: "a" as never, stage: "added", lastProblem: "txt_missing" }),
      domain({ id: "b" as never, stage: "dns_verified" }),
      domain({ id: "c" as never, stage: "certificate_issued", certificateProblem: "stuck" }),
      domain({ id: "d" as never, stage: "live" }),
    ]);
    assert.deepEqual(
      rows.map((r) => [r.chip, r.problem]),
      [
        ["pending", "txt_missing"],
        ["processing", null],
        ["failed", "certificate"],
        ["active", null],
      ],
    );
  });
});

describe("white label", () => {
  it("never offers to hide Powered by Academorix", () => {
    const rows = whiteLabelRows(EMPTY_TENANT_THEME, []);
    const powered = rows.find((r) => r.id === "poweredBy");
    assert.equal(powered?.kind, "stays");
    assert.equal(powered?.inUse, true);
  });

  it("marks the address in use only when a domain is live", () => {
    const addr = (d: CustomDomainView[] | null) =>
      whiteLabelRows(EMPTY_TENANT_THEME, d).find((r) => r.id === "address")?.inUse;
    assert.equal(addr(null), false);
    assert.equal(addr([domain({ stage: "dns_verified" })]), false);
    assert.equal(addr([domain({ stage: "live" })]), true);
  });
});

describe("passes", () => {
  it("counts active and revoked and finds the newest active pass", () => {
    const s = passSummary([
      pass({ id: "wp_1" }),
      pass({ id: "wp_2", createdAt: "2026-11-05T10:00:00Z" }),
      pass({ id: "wp_3", status: "revoked", revokedAt: "2026-11-06T10:00:00Z" }),
      pass({ id: "wp_4", subjectId: "ath_2" }),
    ]);
    assert.equal(s.active, 3);
    assert.equal(s.revoked, 1);
    assert.equal(s.current?.id, "wp_2");
    assert.equal(passSummary([pass({})], "ath_9").current, null);
  });

  it("takes two initials", () => {
    assert.equal(holderInitials("  Lina  Al Mansoori "), "LA");
    assert.equal(holderInitials(""), "");
  });
});
