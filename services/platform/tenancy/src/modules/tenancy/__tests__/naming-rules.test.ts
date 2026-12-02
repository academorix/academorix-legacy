import { AGE_GROUP_TOKEN, NAMING_RULE_KEYS } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, settings, tenancy } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem } from "../../../../../service-kit/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";

/*
 * Naming rules for teams, chat groups and channels (L5, ACA-1841), through the real endpoints:
 * off by default (`tenancy.namingRules`: both endpoints refuse and a create naming a prefix is
 * refused, while a name without one is kept as typed), the academy's prefixes set only by staff
 * with `settings.tenant.edit` at the academy (server-checked), the generic settings write refused
 * (the keys are written by their own endpoint), the audit carrying the prefixes only, and a new
 * team named with an offered prefix (filled with its age group), never twice, while the staff
 * override (no prefix, or an edit) is kept exactly as typed.
 */

let w: CareWorld;
let other: CareWorld;
let branchAdmin: AuthData;
const as = (authData: AuthData) => ({ authData });

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const academyFlag = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "tenancy.namingRules",
      value,
      reason: "naming rules test",
    },
    { authData: operator },
  );

const read = (who: AuthData) => tenancy.namingRules(as(who));
const set = (who: AuthData, rules: { team?: string[]; group?: string[]; channel?: string[] }) =>
  tenancy.updateNamingRules(
    {
      idempotencyKey: idem(),
      team: rules.team ?? [],
      group: rules.group ?? [],
      channel: rules.channel ?? [],
    },
    as(who),
  );

const team = (
  who: AuthData,
  t: { name: string; ageGroup?: string; namePrefix?: string | null; teamId?: string },
) =>
  tenancy.upsertTeam(
    {
      idempotencyKey: idem(),
      ...(t.teamId ? { teamId: t.teamId } : {}),
      branchScopeId: w.branch.id,
      seasonId: null,
      name: t.name,
      sportKey: "football",
      ageGroup: t.ageGroup ?? "U12",
      level: "development",
      capacity: 16,
      coaches: [],
      ...(t.namePrefix !== undefined ? { namePrefix: t.namePrefix } : {}),
    },
    as(who),
  );

beforeAll(async () => {
  w = await careWorld("namingrulesa");
  other = await careWorld("namingrulesb");
  branchAdmin = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.branch.path)],
    name: "Branch Admin",
  });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await academyFlag(w.tenantId, null);
});

describe("off by default", () => {
  it("both endpoints refuse", async () => {
    expect(await code(read(w.owner))).toBe("failed_precondition");
    expect(await code(set(w.owner, { team: ["U12-"] }))).toBe("failed_precondition");
  });

  it("a team named with a prefix is refused; without one the name is kept as typed", async () => {
    expect(await code(team(w.owner, { name: "Lions", namePrefix: "U12-" }))).toBe(
      "failed_precondition",
    );
    expect((await team(w.owner, { name: "  Off Lions " })).name.trim()).toBe("Off Lions");
    // An empty prefix is no prefix: the name stays as typed, flag off.
    expect((await team(w.owner, { name: "Off Tigers", namePrefix: "" })).name).toBe("Off Tigers");
    expect((await team(w.owner, { name: "Off Bears", namePrefix: null })).name).toBe("Off Bears");
  });

  it("the permission is checked before the flag: a caller who may not manage learns nothing of it", async () => {
    for (const who of [w.guardian, w.teen, w.headCoach, w.coach, w.frontDesk, branchAdmin])
      expect(await code(set(who, { team: ["X-"] })), who.userID).toBe("permission_denied");
  });

  it("a team create naming a prefix is refused for a caller who may not create teams, not as 'off'", async () => {
    for (const who of [w.guardian, w.coach])
      expect(await code(team(who, { name: "Lions", namePrefix: "U12-" })), who.userID).toBe(
        "permission_denied",
      );
  });

  it("the generic settings write never stores a prefix", async () => {
    for (const key of Object.values(NAMING_RULE_KEYS))
      expect(
        await code(
          settings.putValue(
            { idempotencyKey: idem(), scope: "tenant", key, value: ["U12-"] },
            as(w.owner),
          ),
        ),
        key,
      ).toBe("failed_precondition");
  });
});

describe("with the flag on for the academy", () => {
  beforeAll(async () => {
    await academyFlag(w.tenantId, true);
  });

  it("every member reads the rules (none by default); only staff with settings.tenant.edit may manage", async () => {
    const owner = await read(w.owner);
    expect(owner).toEqual({
      rules: { team: [], group: [], channel: [] },
      maxPrefixes: 10,
      maxLength: 16,
      ageGroupToken: AGE_GROUP_TOKEN,
      isDefault: true,
      canManage: true,
    });
    expect((await read(w.admin)).canManage).toBe(true);
    for (const who of [w.guardian, w.headCoach, w.coach, w.frontDesk, branchAdmin])
      expect((await read(who)).canManage, who.userID).toBe(false);
  });

  it("an admin sets every kind; every member reads them; the audit has the prefixes only", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    const out = await set(w.admin, {
      team: [`${AGE_GROUP_TOKEN}-`, "GK-"],
      group: ["Parents-"],
      channel: ["News-"],
    });
    expect(out).toMatchObject({
      rules: { team: [`${AGE_GROUP_TOKEN}-`, "GK-"], group: ["Parents-"], channel: ["News-"] },
      isDefault: false,
      canManage: true,
    });
    expect((await read(w.guardian)).rules).toEqual(out.rules);
    const rows = audit.mock.calls.map(([m]) => m).filter((m) => m.action === "settings.updated");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: w.tenantId,
      target: { type: "settings", id: "tenancy.naming" },
      changes: [
        {
          field: "teamPrefixes",
          before: [],
          after: [`${AGE_GROUP_TOKEN}-`, "GK-"],
          class: "public",
        },
        { field: "groupPrefixes", before: [], after: ["Parents-"], class: "public" },
        { field: "channelPrefixes", before: [], after: ["News-"], class: "public" },
      ],
    });
  });

  it("saving the same rules again changes nothing and audits nothing", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    await set(w.owner, {
      team: [`${AGE_GROUP_TOKEN}-`, "GK-"],
      group: ["Parents-"],
      channel: ["News-"],
    });
    expect(audit.mock.calls.filter(([m]) => m.action === "settings.updated")).toHaveLength(0);
  });

  it("refuses prefixes that break the rules", async () => {
    for (const bad of [
      { team: [""] },
      { team: ["   "] },
      { group: [`${AGE_GROUP_TOKEN}-`] },
      { channel: [`${AGE_GROUP_TOKEN}-`] },
      { team: [`${AGE_GROUP_TOKEN}-${AGE_GROUP_TOKEN}`] },
      { team: ["A-", "a-"] },
      { group: ["ThisPrefixIsTooLong-"] },
      { channel: ["<b>-"] },
      { channel: ["--"] },
      { team: Array.from({ length: 11 }, (_, i) => `P${i}-`) },
    ])
      expect(await code(set(w.owner, bad)), JSON.stringify(bad)).toBe("invalid_argument");
    expect((await read(w.owner)).rules.group).toEqual(["Parents-"]);
  });

  it("families, athletes, coaches and a branch admin can't change the rules (server-checked)", async () => {
    for (const who of [w.guardian, w.teen, w.headCoach, w.coach, w.frontDesk, branchAdmin])
      expect(await code(set(who, { team: ["X-"] })), who.userID).toBe("permission_denied");
    expect((await read(w.owner)).rules.team).toEqual([`${AGE_GROUP_TOKEN}-`, "GK-"]);
  });

  it("a new team takes the offered prefix, filled with its age group, never twice", async () => {
    expect((await team(w.owner, { name: "Lions", ageGroup: "U12", namePrefix: "U12-" })).name).toBe(
      "U12-Lions",
    );
    expect((await team(w.owner, { name: "Keepers", namePrefix: "GK-" })).name).toBe("GK-Keepers");
    // Already carries it: kept as typed, not "U14-U14-Hawks".
    expect(
      (await team(w.owner, { name: "U14-Hawks", ageGroup: "U14", namePrefix: "U14-" })).name,
    ).toBe("U14-Hawks");
  });

  it("the staff override is kept: no prefix keeps the name exactly as typed", async () => {
    expect((await team(w.owner, { name: "Falcons", ageGroup: "U12" })).name).toBe("Falcons");
  });

  it("a prefix the academy doesn't offer for that team is refused", async () => {
    for (const namePrefix of ["XX-", "U14-", `${AGE_GROUP_TOKEN}-`, "Parents-", "News-"])
      expect(
        await code(team(w.owner, { name: "Owls", ageGroup: "U12", namePrefix })),
        namePrefix,
      ).toBe("invalid_argument");
  });

  it("a prefix applies on create only: an edit keeps the name staff typed", async () => {
    const t = await team(w.owner, { name: "Eagles", ageGroup: "U12", namePrefix: "U12-" });
    expect(await code(team(w.owner, { teamId: t.id, name: "Eagles", namePrefix: "U12-" }))).toBe(
      "invalid_argument",
    );
    expect((await team(w.owner, { teamId: t.id, name: "Eagles Blue" })).name).toBe("Eagles Blue");
  });

  it("another academy is untouched: still off there", async () => {
    expect(await code(read(other.owner))).toBe("failed_precondition");
    expect(
      await code(
        tenancy.upsertTeam(
          {
            idempotencyKey: idem(),
            branchScopeId: other.branch.id,
            seasonId: null,
            name: "Lions",
            sportKey: "football",
            ageGroup: "U12",
            level: "development",
            capacity: 16,
            coaches: [],
            namePrefix: "U12-",
          },
          as(other.owner),
        ),
      ),
    ).toBe("failed_precondition");
  });
});
