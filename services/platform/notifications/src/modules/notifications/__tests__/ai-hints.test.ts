import { newPublicId, withTenant } from "@academorix/db";
import {
  AI_NOTICE_VERSION,
  planCancelledIntent,
  type NotificationIntent,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ai,
  assistant,
  config,
  iam,
  accounts as identity,
  notifications,
  safety,
  settings,
} from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { giveFamilyConsent } from "../../../../../../academorix/care/safety/src/__tests__/test-world";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/academy/people/src/__tests__/testing";
import { academyInfoOf, deliverIntent, emailFor, pushData } from "../services/core.service";
import { NotificationRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * "Let AI draft this" on inbox items (plan ai-full-scope §5, `ai.hints`). An intent may ask for a
 * hint; the inbox row carries it only when the assistant allows it for the recipient (flag, the
 * academy's AI switch, the recipient's own grants, a child's guardian "yes" for AI). It is never
 * copied into a push or an email, and with `ai.hints` off nothing is ever attached.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let W: TestWorld;
let guardian: AuthData;
let coach: AuthData;
let withYes: string;
let withoutYes: string;

const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: W.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

async function member(role: string, name: string): Promise<AuthData> {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: W.tenantId,
    personas: role === "guardian" ? ["family"] : [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: W.rootScopeId },
    { authData: W.owner },
  );
  return authAs({ tenantID: W.tenantId, grants: [grant(role, W.rootPath)], name, userID: userId });
}

const planIntent = (to: AuthData, over: Partial<NotificationIntent> = {}): NotificationIntent =>
  ({
    ...planCancelledIntent({
      recipientUserId: to.userID,
      planId: newPublicId("plan"),
      at: new Date().toISOString(),
    }),
    dedupeKey: `aihint:${newPublicId("event")}`,
    ai: { kind: "family.billing", recordRef: "pln_1aihint" },
    ...over,
  }) as NotificationIntent;

const stored = (id: string) =>
  getOrm().then((orm) =>
    withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(NotificationRow, { id: id as never }),
    ),
  );

const inboxItem = async (who: AuthData, id: string) =>
  (await notifications.notifications({ folder: "all" }, { authData: who })).items.find(
    (n) => n.id === id,
  );

const allowed = (over: Record<string, unknown>) =>
  assistant.aiHintAllowed(
    {
      recipientUserId: guardian.userID,
      kind: "family.billing",
      category: "payments",
      notificationKind: "plan_cancelled",
      ...over,
    } as Parameters<typeof assistant.aiHintAllowed>[0],
    { authData: authAs({ tenantID: W.tenantId, name: "Notifications" }) },
  );

beforeAll(async () => {
  W = await buildTestWorld("aihint");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: W.owner },
  );
  guardian = await member("guardian", "Mona Guardian");
  coach = await member("coach", "Coach Karim");
  withYes = newPublicId("athlete");
  withoutYes = newPublicId("athlete");
  for (const id of [withYes, withoutYes])
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: W.rootPath,
        firstName: id === withYes ? "Tariq" : "Laila",
        lastName: "Nasser",
        dateOfBirth: "2017-03-02",
        guardians: [{ userId: guardian.userID, name: "Mona Guardian", isPrimary: true }],
        teams: [],
      },
      { authData: W.owner },
    );
  await giveFamilyConsent(guardian); // the family uses the app (first-use consent)
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: withYes, kind: "ai", granted: true },
    { authData: guardian },
  );
});

describe("ai hints on inbox items (flag-off path)", () => {
  it("with ai.hints off no hint is ever attached and the hint endpoints answer not_found", async () => {
    expect((await allowed({})).ai).toBeNull();
    const r = await deliverIntent(W.tenantId, planIntent(guardian));
    expect((await stored(r.notificationId!)).ai ?? null).toBeNull();
    expect((await inboxItem(guardian, r.notificationId!))?.ai).toBeNull();
    for (const call of [
      () => assistant.aiHints({ authData: guardian }),
      () =>
        assistant.aiHintShown(
          { idempotencyKey: idem(), kind: "family.billing" },
          { authData: guardian },
        ),
      () =>
        assistant.aiHintUsed(
          { idempotencyKey: idem(), kind: "family.billing" },
          { authData: guardian },
        ),
      () =>
        assistant.aiHintDismissed(
          { idempotencyKey: idem(), kind: "family.billing" },
          { authData: guardian },
        ),
      () => assistant.resetAiHints({ idempotencyKey: idem() }, { authData: guardian }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("ai hints on inbox items (ai.hints on)", () => {
  beforeAll(() => tenantFlag("ai.hints", true));

  it("an allowed hint is stored and shown in the inbox, never in push or email", async () => {
    const r = await deliverIntent(W.tenantId, planIntent(guardian));
    const row = await stored(r.notificationId!);
    expect(row.ai).toEqual({
      kind: "family.billing",
      capability: "family.billing",
      recordRef: "pln_1aihint",
    });
    expect((await inboxItem(guardian, r.notificationId!))?.ai).toEqual(row.ai);

    const push = JSON.stringify(pushData(W.tenantId, row));
    expect(push).not.toMatch(/family\.billing|capability|pln_1aihint|"ai"/);
    const email = JSON.stringify(
      await emailFor(row, academyInfoOf(null), { name: "Mona Guardian", locale: "en" }),
    );
    expect(email).not.toMatch(/family\.billing|capability|pln_1aihint|Let AI draft/);
  });

  it("the reader's own 'Suggest AI on tasks' off hides it in their inbox", async () => {
    const r = await deliverIntent(W.tenantId, planIntent(guardian));
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: "ai.hints.suggest", value: false },
      { authData: guardian },
    );
    try {
      expect((await inboxItem(guardian, r.notificationId!))?.ai).toBeNull();
    } finally {
      await settings.putValue(
        { idempotencyKey: idem(), scope: "user", key: "ai.hints.suggest", value: true },
        { authData: guardian },
      );
    }
    expect((await inboxItem(guardian, r.notificationId!))?.ai).not.toBeNull();
  });

  it("never on safeguarding, medical or emergency items", async () => {
    expect(
      (await allowed({ category: "safeguarding", notificationKind: "pickup_notice" })).ai,
    ).toBeNull();
    expect(
      (await allowed({ category: "staff", notificationKind: "incident_reported" })).ai,
    ).toBeNull();
    expect((await allowed({ kind: "medical.note" })).ai).toBeNull();
    expect((await allowed({})).ai).not.toBeNull();
  });

  it("only for a capability the recipient's own grants offer", async () => {
    // A guardian gets no coach hint; a coach gets it.
    expect((await allowed({ kind: "coach.session-notes" })).ai).toBeNull();
    expect(
      (await allowed({ kind: "coach.session-notes", recipientUserId: coach.userID })).ai,
    ).toMatchObject({ capability: "coach.session-notes" });
    expect((await allowed({ recipientUserId: coach.userID })).ai).toBeNull();
  });

  it("a child without a guardian 'yes' for AI gets no hint", async () => {
    expect((await allowed({ athleteId: withoutYes })).ai).toBeNull();
    expect((await allowed({ athleteId: withYes })).ai).not.toBeNull();
    const r = await deliverIntent(W.tenantId, planIntent(guardian, { athleteId: withoutYes }));
    expect((await stored(r.notificationId!)).ai ?? null).toBeNull();
  });

  it("not while the academy's AI is off", async () => {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: false,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: W.owner },
    );
    try {
      expect((await allowed({})).ai).toBeNull();
    } finally {
      await ai.updateAiSettings(
        {
          idempotencyKey: idem(),
          acceptedNotice: AI_NOTICE_VERSION,
          enabled: true,
          provider: "anthropic",
          monthlyCap: null,
        },
        { authData: W.owner },
      );
    }
  });
});
