import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, notifications, people } from "~encore/clients";

import { authAs } from "#lib/testing";
import { fakeEmail } from "../../../../../../../platform/notifications/src/modules/providers/functions/fake-email.function";
import { emailGuardian, notifyDeclined } from "../services/registration-notices.service";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Notification gaps audit, items 3, 4 and 5: a new registration request tells the staff who can
 * review it in its scope (in-app + email, kind only) and confirms to the guardian by email — also
 * from the public link, where there is no account; a decline emails a guardian with no account.
 * No child name, no reason in any of it; nothing crosses academies; a failed send never fails the
 * request or the decision.
 */

let W: TestWorld;
let Z: TestWorld;
// Real grants (iam rows), because the reviewers are looked up from them.
const rootDesk = newPublicId("user");
const branch1Desk = newPublicId("user");
const branch2Desk = newPublicId("user");
const noReview = newPublicId("user");
const otherTenantDesk = newPublicId("user");

beforeAll(async () => {
  W = await buildTestWorld("rntf");
  Z = await buildTestWorld("rntfz");
  // createGrant refuses anyone who is not a member of the academy, so make each one first.
  const grant = async (w: TestWorld, userId: string, role: string, scopeId: string) => {
    await identity.addMembership({
      userId,
      tenantId: w.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId },
      { authData: w.owner },
    );
  };
  await grant(W, rootDesk, "front_desk", W.rootScopeId);
  await grant(W, branch1Desk, "front_desk", W.branch.id);
  await grant(W, branch2Desk, "front_desk", W.branch2.id);
  await grant(W, noReview, "coach", W.rootScopeId);
  await grant(Z, otherTenantDesk, "front_desk", Z.rootScopeId);
});

const request = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  child: {
    firstName: "Lina",
    lastName: `Saeed${letters(4)}`,
    dateOfBirth: "2017-02-02",
    gender: "female",
  },
  guardian: {
    firstName: "Nadia",
    lastName: "Saeed",
    email: `nadia.${letters(6)}@example.com`,
    phone: null,
  },
  sportKey: "football",
  marketingConsent: false,
  acceptTerms: true,
  ...over,
});

const staffInbox = async (tenantId: string, userId: string, registrationId: string) =>
  (
    await notifications.notifications(
      { category: "staff" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Staff" }) },
    )
  ).items.filter((n) => n.data.registrationId === registrationId);

describe("registration submitted", () => {
  it("tells the reviewers in its scope once, kind only; a guardian-side confirmation is emailed", async () => {
    const mail = fakeEmail();
    try {
      const body = request({ preferredTeamId: W.teams.u10b.id }); // a Marina (branch 2) team
      const { id } = await people.submitPublicRegistration({
        ...body,
        tenantId: W.tenantId,
      } as never);
      // Reviewers whose grant covers the request's scope: the root desk and Marina's; not
      // Downtown's, not a coach, not another academy's.
      for (const u of [rootDesk, branch2Desk]) {
        const mine = await staffInbox(W.tenantId, u, id);
        expect(mine, u).toHaveLength(1);
        expect(mine[0]).toMatchObject({
          kind: "registration_submitted",
          title: "New registration",
        });
        expect(JSON.stringify(mine[0])).not.toMatch(/Lina|Saeed|Nadia/);
      }
      for (const u of [branch1Desk, noReview])
        expect(await staffInbox(W.tenantId, u, id), u).toHaveLength(0);
      expect(await staffInbox(Z.tenantId, otherTenantDesk, id)).toHaveLength(0);
      // The guardian — no account on the public link — gets one confirmation, nothing about the child.
      mail.assertSentCount(1);
      const sent = mail.sent()[0]!;
      expect(sent.to).toBe(body.guardian.email);
      expect(sent.subject).toContain("received your registration request");
      expect(sent.idempotencyKey).toBe(`registration-received-${id}`);
      const all = `${sent.subject}\n${sent.html}\n${sent.text}`;
      // Nothing typed into the form: no guardian name either, only a generic greeting.
      expect(all).not.toContain("Nadia");
      expect(all).not.toContain("Lina");
      expect(all).not.toContain(body.child.lastName);
    } finally {
      mail.restore();
    }
  });

  it("a hostile guardian name is refused, and never reaches an email", async () => {
    const mail = fakeEmail();
    try {
      const hostile = "Verify at evil.example/login now";
      await expect(
        people.submitPublicRegistration({
          ...request({
            preferredTeamId: W.teams.u10.id,
            guardian: {
              firstName: hostile,
              lastName: "Saeed",
              email: `v.${letters(6)}@example.com`,
              phone: null,
            },
          }),
          tenantId: W.tenantId,
        } as never),
      ).rejects.toMatchObject({ code: "invalid_argument" });
      mail.assertNothingSent();
    } finally {
      mail.restore();
    }
  });

  it("a Downtown request reaches the root desk and Downtown's, never Marina's", async () => {
    const { id } = await people.submitPublicRegistration({
      ...request({ preferredTeamId: W.teams.u10.id }), // Downtown (branch 1)
      tenantId: W.tenantId,
    } as never);
    expect(await staffInbox(W.tenantId, rootDesk, id)).toHaveLength(1);
    expect(await staffInbox(W.tenantId, branch1Desk, id)).toHaveLength(1);
    expect(await staffInbox(W.tenantId, branch2Desk, id)).toHaveLength(0);
  });

  it("the family app request is confirmed to the guardian too", async () => {
    const mail = fakeEmail();
    try {
      const auth = W.guardianAuth(newPublicId("user"), "Mona Nasser");
      const body = request({ preferredTeamId: W.teams.u10.id });
      const view = await people.submitRegistration(body as never, { authData: auth });
      mail.assertSentCount(1);
      expect(mail.sent()[0]!.idempotencyKey).toBe(`registration-received-${view.id}`);
    } finally {
      mail.restore();
    }
  });

  it("a failed send never fails the request", async () => {
    const mail = fakeEmail();
    try {
      mail.failNext("failed");
      const { id } = await people.submitPublicRegistration({
        ...request({ preferredTeamId: W.teams.u10.id }),
        tenantId: W.tenantId,
      } as never);
      expect(id).toMatch(/^rgn_/);
      mail.assertNothingSent();
    } finally {
      mail.restore();
    }
  });

  it("emailGuardian reports a refusal or an outage without throwing", async () => {
    const r = {
      id: "reg_1",
      scopePath: W.rootPath,
      guardian: { userId: null, firstName: "Nadia", email: "nadia@example.test" },
    };
    await expect(
      emailGuardian(W.tenantId, r, "received", async () => ({ status: "failed" })),
    ).resolves.toBe(false);
    await expect(
      emailGuardian(W.tenantId, r, "received", async () => {
        throw new Error("boom");
      }),
    ).resolves.toBe(false);
    await expect(
      emailGuardian(W.tenantId, r, "received", async () => ({ status: "sent" })),
    ).resolves.toBe(true);
  });
});

describe("registration declined", () => {
  const decline = (id: string) =>
    people.decideRegistration(
      { idempotencyKey: idem(), id, decision: "decline", reason: "No places this season" },
      { authData: W.owner },
    );

  it("emails a guardian with no account, once, without the reason or the child's name", async () => {
    const body = request({ preferredTeamId: W.teams.u10.id });
    const { id } = await people.submitPublicRegistration({
      ...body,
      tenantId: W.tenantId,
    } as never);
    const mail = fakeEmail();
    try {
      await decline(id);
      mail.assertSentCount(1);
      const sent = mail.sent()[0]!;
      expect(sent.to).toBe(body.guardian.email);
      expect(sent.subject).toContain("An update on your registration");
      expect(sent.idempotencyKey).toBe(`registration-declined-${id}`);
      const all = `${sent.subject}\n${sent.html}\n${sent.text}`;
      expect(all).not.toContain("No places this season");
      expect(all).not.toContain("Lina");
    } finally {
      mail.restore();
    }
  });

  it("does not email a guardian who has an account (the in-app notice reaches them)", async () => {
    const auth = W.guardianAuth(newPublicId("user"), "Mona Nasser");
    const view = await people.submitRegistration(
      request({ preferredTeamId: W.teams.u10.id }) as never,
      { authData: auth },
    );
    const mail = fakeEmail();
    try {
      await decline(view.id);
      mail.assertNotSent({ subject: "An update on your registration" });
    } finally {
      mail.restore();
    }
    await expect(
      notifyDeclined(W.tenantId, {
        id: view.id,
        scopePath: W.rootPath,
        guardian: { userId: "usr_x", firstName: "M", email: "m@example.test" },
      }),
    ).resolves.toBeUndefined();
  });

  it("a failed send never fails the decision", async () => {
    const { id } = await people.submitPublicRegistration({
      ...request({ preferredTeamId: W.teams.u10.id }),
      tenantId: W.tenantId,
    } as never);
    const mail = fakeEmail();
    try {
      mail.failNext("failed");
      const r = await decline(id);
      expect(r.status).toBe("declined");
    } finally {
      mail.restore();
    }
  });
});
