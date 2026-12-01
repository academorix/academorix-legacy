import { COMMUNITY_QUICK_REACTIONS, QUICK_REACTION_CHOICES } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config, settings } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { forgetSettings } from "../modules/access/listeners/settings-read.listener";
import { communityWorld, type CommunityWorld } from "./test-world";

/*
 * The academy's three quick reactions in the Community (L3, ACA-1839), through the real endpoints:
 * off by default (`comms.quickReactions`: both endpoints refuse, the home keeps the standard six),
 * exactly three different reactions from the list, staff with `settings.tenant.edit` at the academy
 * only (checked on the server), the generic settings write refused (the key is written by its own
 * endpoint), the home following the academy's choice, and the audit carrying the emoji only.
 */

let W: CommunityWorld;
let B: CommunityWorld;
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
      key: "comms.quickReactions",
      value,
      reason: "quick reactions test",
    },
    { authData: operator },
  );

const read = (who: AuthData) => community.communityQuickReactions(as(who));
const set = (who: AuthData, reactions: string[]) =>
  community.updateCommunityQuickReactions({ idempotencyKey: idem(), reactions }, as(who));

beforeAll(async () => {
  W = await communityWorld("cmquicka");
  B = await communityWorld("cmquickb");
  branchAdmin = authAs({
    tenantID: W.tenantId,
    grants: [grant("admin", W.branch.path)],
    name: "Branch Admin",
  });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await academyFlag(W.tenantId, null);
  await academyFlag(B.tenantId, null);
});

describe("off by default", () => {
  it("both endpoints refuse and the home keeps the standard six", async () => {
    expect(await code(read(W.owner))).toBe("failed_precondition");
    expect(await code(set(W.owner, ["⚽", "👏", "🏆"]))).toBe("failed_precondition");
    const home = await community.communityHome(as(W.guardian));
    expect(home.quickReactions).toEqual([...COMMUNITY_QUICK_REACTIONS]);
  });

  it("the generic settings write never stores the set, flag on or off", async () => {
    expect(
      await code(
        settings.putValue(
          {
            idempotencyKey: idem(),
            scope: "tenant",
            key: "community.quickReactions",
            value: ["⚽", "👏", "🏆"],
          },
          as(W.owner),
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("with the flag on for the academy", () => {
  beforeAll(async () => {
    await academyFlag(W.tenantId, true);
  });

  it("every member reads the default three; only staff with settings.tenant.edit may manage", async () => {
    const owner = await read(W.owner);
    expect(owner).toMatchObject({
      surface: "community",
      reactions: ["❤️", "👏", "🔥"],
      count: 3,
      isDefault: true,
      canManage: true,
    });
    expect(owner.choices).toEqual([...QUICK_REACTION_CHOICES]);
    expect((await read(W.admin)).canManage).toBe(true);
    expect((await read(W.guardian)).canManage).toBe(false);
    expect((await read(W.headCoach)).canManage).toBe(false);
    expect((await read(branchAdmin)).canManage).toBe(false);
    expect((await community.communityHome(as(W.guardian))).quickReactions).toEqual([
      "❤️",
      "👏",
      "🔥",
    ]);
  });

  it("an owner sets three; the home and every member follow; the audit has the emoji only", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    const out = await set(W.owner, [" ⚽", "👏", "🏆 "]);
    expect(out).toMatchObject({ reactions: ["⚽", "👏", "🏆"], isDefault: false, canManage: true });
    await forgetSettings(W.tenantId);
    expect((await read(W.guardian)).reactions).toEqual(["⚽", "👏", "🏆"]);
    expect((await community.communityHome(as(W.teen))).quickReactions).toEqual(["⚽", "👏", "🏆"]);
    const rows = audit.mock.calls.map(([m]) => m).filter((m) => m.action === "settings.updated");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: W.tenantId,
      target: { type: "settings", id: "community.quickReactions" },
      changes: [
        {
          field: "quickReactions",
          before: ["❤️", "👏", "🔥"],
          after: ["⚽", "👏", "🏆"],
          class: "public",
        },
      ],
    });
  });

  it("the same set again changes nothing and audits nothing", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    await set(W.owner, ["⚽", "👏", "🏆"]);
    expect(audit.mock.calls.filter(([m]) => m.action === "settings.updated")).toEqual([]);
  });

  it("an idempotency key replays the first answer", async () => {
    const key = idem();
    const first = await community.updateCommunityQuickReactions(
      { idempotencyKey: key, reactions: ["🏆", "⚽", "👏"] },
      as(W.admin),
    );
    const again = await community.updateCommunityQuickReactions(
      { idempotencyKey: key, reactions: ["🏆", "⚽", "👏"] },
      as(W.admin),
    );
    expect(again).toEqual(first);
    await set(W.admin, ["⚽", "👏", "🏆"]);
  });

  it("refuses anything but exactly three different reactions from the list", async () => {
    for (const bad of [
      [],
      ["⚽", "👏"],
      ["⚽", "👏", "🏆", "🔥"],
      ["⚽", "⚽", "🏆"],
      ["⚽", "👏", "🦄"],
      ["⚽", "👏", "lol"],
      ["⚽", "👏", ""],
    ])
      expect(await code(set(W.owner, bad)), JSON.stringify(bad)).toBe("invalid_argument");
    await forgetSettings(W.tenantId);
    expect((await read(W.owner)).reactions).toEqual(["⚽", "👏", "🏆"]);
  });

  it("members, coaches and a branch admin can't change the set (server-checked)", async () => {
    for (const who of [W.guardian, W.teen, W.headCoach, W.coach, branchAdmin])
      expect(await code(set(who, ["🔥", "💪", "🏅"])), who.userID).toBe("permission_denied");
    await forgetSettings(W.tenantId);
    expect((await read(W.owner)).reactions).toEqual(["⚽", "👏", "🏆"]);
  });

  it("another academy keeps its own: still off there, and its home unchanged", async () => {
    expect(await code(read(B.owner))).toBe("failed_precondition");
    expect((await community.communityHome(as(B.guardian))).quickReactions).toEqual([
      ...COMMUNITY_QUICK_REACTIONS,
    ]);
    await academyFlag(B.tenantId, true);
    expect((await read(B.owner)).reactions).toEqual(["❤️", "👏", "🔥"]);
  });

  it("switching the flag off again brings back the standard six; the choice is kept", async () => {
    await academyFlag(W.tenantId, false);
    expect(await code(read(W.owner))).toBe("failed_precondition");
    expect((await community.communityHome(as(W.guardian))).quickReactions).toEqual([
      ...COMMUNITY_QUICK_REACTIONS,
    ]);
    await academyFlag(W.tenantId, true);
    await forgetSettings(W.tenantId);
    expect((await read(W.guardian)).reactions).toEqual(["⚽", "👏", "🏆"]);
  });
});
