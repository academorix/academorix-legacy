import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, frontdesk } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { AnnouncementRow } from "../../../../platform/notifications/src/database/entities/entities";
import { getOrm as notificationsOrm } from "../../../../platform/notifications/src/database/orm";
import {
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";

/*
 * L-C1 (ACA-1452): the reception screen's read (the screen itself waits for its board). HIGH:
 * a lobby screen is seen by anyone, so it must carry no person. Pinned: off by default for every
 * role; desk roles and head coaches only; sessions are team, kind, place and times (no title,
 * note, roster or count; a private session left out); notices are pinned announcements to
 * families from the last 30 days; another academy sees none of it.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const DAY = 86_400_000;
let w: OpsWorld;
let B: OpsWorld;
let session = "";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "frontDesk.receptionScreen",
      value,
      reason: "test",
    },
    { authData: operator },
  );
const screen = (who: AuthData) => frontdesk.receptionScreen({}, { authData: who });

async function announce(
  tenantId: string,
  over: {
    title: string;
    pinned: boolean;
    daysAgo: number;
    personas?: string[];
    teamIds?: string[];
  },
) {
  await withTenant(await notificationsOrm(), { tenantID: tenantId }, async (em) => {
    const at = new Date(Date.now() - over.daysAgo * DAY);
    em.create(AnnouncementRow, {
      id: newPublicId("announcement"),
      tenantId,
      audience: {
        scopeIds: [],
        teamIds: over.teamIds ?? [],
        personas: over.personas ?? ["guardian"],
      },
      channels: ["in_app"],
      title: over.title,
      body: "Details at the desk.",
      translations: {},
      pinned: over.pinned,
      sendAt: at,
      status: "sent",
      recipients: 3,
      recipientIds: [],
      audienceLabel: "Families",
      createdBy: newPublicId("user"),
      createdAt: at,
      idempotencyKey: null,
      sendingSince: null,
    });
    await em.flush();
  });
}

beforeAll(async () => {
  w = await opsWorld("rscreen");
  B = await opsWorld("rscreenb");
  session = await oneOff(w, 0, laterToday());
  await announce(w.tenantId, { title: "Pool closed on Friday", pinned: true, daysAgo: 1 });
  await announce(w.tenantId, { title: "Not pinned", pinned: false, daysAgo: 1 });
  await announce(w.tenantId, {
    title: "Staff only",
    pinned: true,
    daysAgo: 1,
    personas: ["coach"],
  });
  await announce(w.tenantId, { title: "Too old", pinned: true, daysAgo: 40 });
  await announce(w.tenantId, {
    title: "U10 kit day",
    pinned: true,
    daysAgo: 1,
    teamIds: [w.u10.id],
  });
  await announce(B.tenantId, { title: "Academy B notice", pinned: true, daysAgo: 1 });
});

afterAll(async () => {
  await flag(w.tenantId, null);
  await flag(B.tenantId, null);
});

describe("off by default", () => {
  it("not_found for every role, the desk and the owner included", async () => {
    for (const who of [w.frontDesk, w.owner, w.headCoach, w.guardian])
      expect(await code(screen(who))).toBe("not_found");
  });
});

describe("with the flag on", () => {
  beforeAll(async () => {
    await flag(w.tenantId, true);
    await flag(B.tenantId, true);
  });

  it("the desk sees today's session as team, kind, place and times, and nothing about a child", async () => {
    const r = await screen(w.frontDesk);
    const s = r.sessions.find((x) => x.eventId === session);
    expect(s).toMatchObject({ kind: "training", cancelled: false });
    expect(typeof s?.teamName).toBe("string");
    expect(Object.keys(s ?? {}).sort()).toEqual(
      [
        "cancelled",
        "endsAt",
        "eventId",
        "kind",
        "phase",
        "sportKey",
        "startsAt",
        "teamName",
        "venue",
      ].sort(),
    );
    const text = JSON.stringify(r);
    for (const id of [...w.u10.athletes, ...w.u12.athletes])
      expect({ id, found: text.includes(id) }).toEqual({ id, found: false });
    expect(text).not.toMatch(/ath_|usr_|"roster"|"arrivals"|"notes"|"title":"Training"/);
  });

  it("notices: pinned family announcements from the last 30 days only", async () => {
    const r = await screen(w.frontDesk);
    expect(r.notices.map((n) => n.title)).toEqual(["Pool closed on Friday"]);
    expect(r.notices[0]?.body).toBe("Details at the desk.");
  });

  it("a head coach may open it; a guardian may not", async () => {
    expect(await code(screen(w.headCoach))).toBe("ok");
    expect(await code(screen(w.guardian))).toBe("permission_denied");
  });

  it("scores carry counts and club names only", async () => {
    const r = await screen(w.frontDesk);
    for (const s of r.scores)
      expect(Object.keys(s).sort()).toEqual(
        [
          "fixtureId",
          "opponent",
          "ours",
          "scoresHidden",
          "sportKey",
          "startsAt",
          "status",
          "teamName",
          "theirs",
        ].sort(),
      );
  });

  it("another academy sees none of this academy's sessions or notices", async () => {
    const r = await screen(B.frontDesk);
    expect(r.sessions.map((s) => s.eventId)).not.toContain(session);
    expect(r.notices.map((n) => n.title)).toEqual(["Academy B notice"]);
  });

  it("switched off again: not_found", async () => {
    await flag(w.tenantId, false);
    expect(await code(screen(w.frontDesk))).toBe("not_found");
    await flag(w.tenantId, true);
  });
});
