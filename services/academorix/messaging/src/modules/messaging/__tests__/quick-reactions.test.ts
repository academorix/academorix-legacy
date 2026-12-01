import { QUICK_REACTION_CHOICES } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, messaging, settings } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { forgetSettings } from "../listeners/settings-read.listener";

/*
 * The academy's three quick reactions under a message (L3, ACA-1839), through the real endpoints:
 * off by default (`comms.quickReactions`: both endpoints refuse), exactly three different reactions
 * from the list, staff with `settings.tenant.edit` at the academy only (checked on the server), the
 * generic settings write refused (the key is written by its own endpoint), and the audit carrying
 * the emoji only. Reacting with any emoji from the picker keeps working either way.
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
      key: "comms.quickReactions",
      value,
      reason: "quick reactions test",
    },
    { authData: operator },
  );

const read = (who: AuthData) => messaging.messagingQuickReactions(as(who));
const set = (who: AuthData, reactions: string[]) =>
  messaging.updateMessagingQuickReactions({ idempotencyKey: idem(), reactions }, as(who));

beforeAll(async () => {
  w = await careWorld("msgquicka");
  other = await careWorld("msgquickb");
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
    expect(await code(set(w.owner, ["⚽", "👏", "🏆"]))).toBe("failed_precondition");
  });

  it("the generic settings write never stores the set", async () => {
    expect(
      await code(
        settings.putValue(
          {
            idempotencyKey: idem(),
            scope: "tenant",
            key: "messaging.quickReactions",
            value: ["⚽", "👏", "🏆"],
          },
          as(w.owner),
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("with the flag on for the academy", () => {
  beforeAll(async () => {
    await academyFlag(w.tenantId, true);
  });

  it("every member reads the default three; only staff with settings.tenant.edit may manage", async () => {
    const owner = await read(w.owner);
    expect(owner).toMatchObject({
      surface: "messaging",
      reactions: ["👍", "❤️", "😂"],
      count: 3,
      isDefault: true,
      canManage: true,
    });
    expect(owner.choices).toEqual([...QUICK_REACTION_CHOICES]);
    expect((await read(w.admin)).canManage).toBe(true);
    expect((await read(w.guardian)).canManage).toBe(false);
    expect((await read(w.headCoach)).canManage).toBe(false);
    expect((await read(branchAdmin)).canManage).toBe(false);
  });

  it("an admin sets three; every member reads them; the audit has the emoji only", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    const out = await set(w.admin, ["⚽", "🙌", "🏆"]);
    expect(out).toMatchObject({ reactions: ["⚽", "🙌", "🏆"], isDefault: false, canManage: true });
    await forgetSettings(w.tenantId);
    expect((await read(w.guardian)).reactions).toEqual(["⚽", "🙌", "🏆"]);
    const rows = audit.mock.calls.map(([m]) => m).filter((m) => m.action === "settings.updated");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: w.tenantId,
      target: { type: "settings", id: "messaging.quickReactions" },
      changes: [
        {
          field: "quickReactions",
          before: ["👍", "❤️", "😂"],
          after: ["⚽", "🙌", "🏆"],
          class: "public",
        },
      ],
    });
  });

  it("refuses anything but exactly three different reactions from the list", async () => {
    for (const bad of [
      [],
      ["⚽", "🙌"],
      ["⚽", "🙌", "🏆", "🔥"],
      ["⚽", "⚽", "🏆"],
      ["⚽", "🙌", "🦄"],
      ["⚽", "🙌", "ok"],
      ["⚽", "🙌", ""],
    ])
      expect(await code(set(w.owner, bad)), JSON.stringify(bad)).toBe("invalid_argument");
    await forgetSettings(w.tenantId);
    expect((await read(w.owner)).reactions).toEqual(["⚽", "🙌", "🏆"]);
  });

  it("families, athletes, coaches and a branch admin can't change the set (server-checked)", async () => {
    for (const who of [w.guardian, w.teen, w.headCoach, w.coach, w.frontDesk, branchAdmin])
      expect(await code(set(who, ["🔥", "💪", "🏅"])), who.userID).toBe("permission_denied");
    await forgetSettings(w.tenantId);
    expect((await read(w.owner)).reactions).toEqual(["⚽", "🙌", "🏆"]);
  });

  it("another academy is untouched: still off there", async () => {
    expect(await code(read(other.owner))).toBe("failed_precondition");
  });

  it("any emoji from the picker still reacts to a message", async () => {
    const t = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Kit", userIds: [w.headCoach.userID], body: "Size?" },
      as(w.guardian),
    );
    const first = t.messages[0];
    expect(first).toBeDefined();
    if (!first) return;
    const r = await messaging.reactToMessage(
      { idempotencyKey: idem(), messageId: first.id, emoji: "🥇", on: true },
      as(w.headCoach),
    );
    expect(r.reactions.map((x) => x.emoji)).toEqual(["🥇"]);
  });
});
