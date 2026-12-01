import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  iam,
  accounts as identity,
  marketing,
  notifications,
  people,
  settings,
  tenancy,
} from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { opsWorld, type OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import {
  attributionOf,
  dropWithdrawnQuotes,
  requireQuotesApproved,
  withoutGuardianWords,
  withoutRevokedQuotes,
} from "../actions/site-asks.action";
import { ERASED_QUOTE, onAccountErasedSiteAsks } from "../listeners/site-asks-erasure.listener";
import { SHOW_ME_KEY } from "../services/site-coaches.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The website asks (boards CoachConsent and QuotePermission). Ask more staff reaches only staff
 * who haven't answered, at most once a day each, ids only in the notification. A staff member's
 * own Website profile is theirs to answer (their setting) with a surname switch and a short bio.
 * Ask a guardian reaches a guardian of this academy only, once a day; the notification never
 * carries the quote, a name or a child. The guardian answers yes with how to be named or no, and
 * can take a yes back: the quote leaves the live document and an emptied section is hidden.
 * Another member never reads someone else's ask.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const as = (a: AuthData) => ({ authData: a });

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("sask");
  B = await opsWorld("saskb");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A staff member with an account and a staff record. */
async function staffMember(w: OpsWorld, name: string, title: string) {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: w.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role: "coach", scopeId: w.rootScopeId },
    as(w.owner),
  );
  const { staffId } = await tenancy.saveStaff({ userId, name, title, email: null }, as(w.owner));
  return {
    userId,
    staffId,
    auth: authAs({
      tenantID: w.tenantId,
      userID: userId,
      grants: [grant("coach", w.rootPath)],
      name,
    }),
  };
}

/** Capture the intents handed to notifications. */
function intents() {
  const sent: { kind: string; category: string; recipientUserId: string; data: unknown }[] = [];
  vi.spyOn(notifications, "emitIntents").mockImplementation(async (req) => {
    sent.push(...(req.intents as never[]));
    return { delivered: req.intents.length, duplicates: 0 };
  });
  return sent;
}

describe("Ask more staff", () => {
  it("asks only staff who haven't answered, once a day each, ids only", async () => {
    const omar = await staffMember(A, "Omar Haddad", "Head football coach");
    const noor = await staffMember(A, "Noor Kareem", "Front desk");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value: true },
      as(omar.auth),
    );
    const sent = intents();
    const first = await marketing.askSiteCoaches(
      { idempotencyKey: idem(), refs: [omar.staffId, noor.staffId] },
      as(A.owner),
    );
    expect(first).toEqual({ asked: 1, waiting: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      category: "staff",
      kind: "website_profile_asked",
      recipientUserId: noor.userId,
    });
    expect(Object.keys(sent[0]!.data as object)).toEqual(["askId"]);
    // Asked again the same day: nobody is asked twice.
    const again = await marketing.askSiteCoaches(
      { idempotencyKey: idem(), refs: [omar.staffId, noor.staffId] },
      as(A.owner),
    );
    expect(again).toEqual({ asked: 0, waiting: 1 });
    expect(sent).toHaveLength(1);
    const { asks } = await marketing.siteCoachAsks(as(A.owner));
    expect(asks.map((x) => x.ref)).toContain(noor.staffId);
    expect(asks.map((x) => x.ref)).not.toContain(omar.staffId);
    // Another academy sees none of it; a coach can't ask.
    expect((await marketing.siteCoachAsks(as(B.owner))).asks).toEqual([]);
    expect(await code(marketing.askSiteCoaches({ idempotencyKey: idem() }, as(A.coach)))).toBe(
      "permission_denied",
    );
  });

  it("the staff member answers in the app: yes, surname, short bio; theirs only", async () => {
    const sara = await staffMember(A, "Sara Nasser", "Swimming coach");
    const before = await marketing.myWebsiteProfile(as(sara.auth));
    expect(before).toMatchObject({
      ref: sara.staffId,
      firstName: "Sara",
      surname: "Nasser",
      title: "Swimming coach",
      shows: null,
      since: null,
      showSurname: false,
      bio: "",
    });
    const after = await marketing.saveMyWebsiteProfile(
      { idempotencyKey: idem(), shows: true, showSurname: true, bio: "  Calm,   patient. " },
      as(sara.auth),
    );
    expect(after).toMatchObject({ shows: true, showSurname: true, bio: "Calm, patient." });
    expect(after.since).not.toBeNull();
    // The editor's chips read the same answer.
    const { answers } = await marketing.siteCoachAnswers({ refs: sara.staffId }, as(A.owner));
    expect(answers[0]).toMatchObject({ ref: sara.staffId, shows: true });
    const off = await marketing.saveMyWebsiteProfile(
      { idempotencyKey: idem(), shows: false },
      as(sara.auth),
    );
    expect(off).toMatchObject({ shows: false, showSurname: true, bio: "Calm, patient." });
    expect(
      await code(
        marketing.saveMyWebsiteProfile(
          { idempotencyKey: idem(), shows: true, bio: "x".repeat(161) },
          as(sara.auth),
        ),
      ),
    ).toBe("invalid_argument");
    // Not staff here (a guardian): no website profile.
    expect(await code(marketing.myWebsiteProfile(as(A.guardian)))).toBe("not_found");
  });
});

describe("Ask a guardian", () => {
  /**
   * The world's children live in scheduling only, so people answers its real guardian links as
   * not active; here the links people holds are read as they are, each child active.
   */
  const names = () => {
    const real = people.guardianChildrenInternal.bind(people);
    vi.spyOn(people, "guardianChildrenInternal").mockImplementation(async (req) => {
      const out = await real({ ...req, userId: undefined });
      return {
        links: out.links
          .filter((l) => l.userId === req.userId)
          .map((l) => ({ ...l, active: true })),
      };
    });
    return vi.spyOn(people, "billingNames").mockImplementation(async (req) => ({
      athletes: req.athleteIds.map((id) => ({ id, teamName: "Boys football, U10" })) as never,
      users: req.userIds.map((userId) => ({
        userId,
        name: "Fatima Al Zaabi",
        email: "fatima@example.test",
      })),
    }));
  };

  it("asks a guardian of this academy, once a day, naming nobody in the notification", async () => {
    names();
    const sent = intents();
    const quote = "Zayd talks about Coach Omar all the way home.";
    const ask = await marketing.askSiteQuote(
      {
        idempotencyKey: idem(),
        guardianId: A.guardian.userID,
        quote,
        source: "From your feedback after the autumn term",
      },
      as(A.owner),
    );
    expect(ask).toMatchObject({ quote, status: "asked", attribution: null, permission: null });
    expect(ask.id).toMatch(/^qas_[A-Za-z0-9_-]{12}$/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      category: "documents",
      kind: "quote_permission_asked",
      recipientUserId: A.guardian.userID,
      data: { askId: ask.id },
    });
    expect(JSON.stringify(sent[0])).not.toContain("Zayd");
    expect(
      await code(
        marketing.askSiteQuote(
          { idempotencyKey: idem(), guardianId: A.guardian.userID, quote: "Again" },
          as(A.owner),
        ),
      ),
    ).toBe("failed_precondition");
    // Not a guardian here (another academy's, or nobody): the same not_found.
    expect(
      await code(
        marketing.askSiteQuote(
          { idempotencyKey: idem(), guardianId: B.guardian.userID, quote },
          as(A.owner),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.askSiteQuote(
          { idempotencyKey: idem(), guardianId: A.otherGuardian.userID, quote },
          as(A.coach),
        ),
      ),
    ).toBe("permission_denied");
  });

  it("a guardian whose links are all inactive is asked nothing: not_found, no existence leak (SI30)", async () => {
    vi.spyOn(notifications, "emitIntents").mockResolvedValue({ delivered: 0, duplicates: 0 });
    // The same links as above, each one NOT active (a child who left, a guardian removed).
    const real = people.guardianChildrenInternal.bind(people);
    const links = vi.spyOn(people, "guardianChildrenInternal").mockImplementation(async (req) => {
      const out = await real({ ...req, userId: undefined });
      return {
        links: out.links
          .filter((l) => l.userId === req.userId)
          .map((l) => ({ ...l, active: false })),
      };
    });
    // The link exists in people (a guardian of this academy), only the inactive flag differs.
    const ask = (guardianId: string) =>
      code(
        marketing.askSiteQuote(
          { idempotencyKey: idem(), guardianId, quote: "Lina loves it here." },
          as(A.owner),
        ),
      );
    // Without the active check this would go on to ask (or fail on the daily limit): never not_found.
    expect(await ask(A.otherGuardian.userID)).toBe("not_found");
    expect(await ask(A.guardian.userID)).toBe("not_found");
    links.mockRestore();
  });

  it("the guardian says yes their way, can take it back; the quote leaves the live site", async () => {
    names();
    const sent = intents();
    const ask = await marketing.askSiteQuote(
      {
        idempotencyKey: idem(),
        guardianId: A.otherGuardian.userID,
        quote: "Lina swims a length now.",
      },
      as(A.owner),
    );
    // Only the guardian asked reads it.
    expect((await marketing.myQuoteAsks(as(A.otherGuardian))).asks.map((x) => x.id)).toContain(
      ask.id,
    );
    expect(await code(marketing.myQuoteAsk({ id: ask.id }, as(A.guardian)))).toBe("not_found");
    expect(await code(marketing.myQuoteAsk({ id: ask.id }, as(B.otherGuardian)))).toBe("not_found");
    expect(
      await code(
        marketing.answerQuoteAsk(
          { idempotencyKey: idem(), id: ask.id, answer: "yes" },
          as(A.otherGuardian),
        ),
      ),
    ).toBe("invalid_argument");
    const yes = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "short" },
      as(A.otherGuardian),
    );
    expect(yes).toMatchObject({ status: "yes", nameAs: "short" });
    expect(yes.since).not.toBeNull();
    expect(yes.history.map((h) => h.event)).toEqual(["asked", "yes"]);
    expect(sent.at(-1)).toMatchObject({
      category: "staff",
      kind: "website_quote_answered",
      recipientUserId: A.owner.userID,
      data: { askId: ask.id, answer: "yes" },
    });
    const listed = (await marketing.siteQuoteAsks(as(A.owner))).asks.find((x) => x.id === ask.id)!;
    expect(listed.attribution).toMatchObject({
      en: "Fatima A., guardian",
      ar: "Fatima A.، وليّ أمر",
      ru: "Fatima A., родитель",
    });
    expect(listed.permission).toEqual({
      recordedBy: A.otherGuardian.userID,
      recordedAt: yes.since,
    });
    // The live document keeps the quote while the yes stands, and drops it once taken back.
    const doc = {
      pages: [
        {
          sections: [
            { kind: "hero" },
            { kind: "quotes", items: [{ quote: { en: "Lina…" }, permission: listed.permission }] },
          ],
        },
      ],
    };
    const orm = await getOrm();
    const read = () =>
      withTenant(orm, { tenantID: A.tenantId }, (em) => dropWithdrawnQuotes(em, doc));
    expect(await read()).toBe(doc);
    const off = await marketing.withdrawQuoteAsk(
      { idempotencyKey: idem(), id: ask.id },
      as(A.otherGuardian),
    );
    expect(off).toMatchObject({ status: "withdrawn", since: null });
    expect(off.withdrawnAt).not.toBeNull();
    expect(sent.at(-1)).toMatchObject({ data: { askId: ask.id, answer: "withdrawn" } });
    expect((await read()).pages[0]!.sections.map((s) => s.kind)).toEqual(["hero"]);
    // Saying yes again the same way brings it back with the same permission record.
    const same = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "short" },
      as(A.otherGuardian),
    );
    expect(same.since).toBe(yes.since);
    expect(await read()).toBe(doc);
    await marketing.withdrawQuoteAsk({ idempotencyKey: idem(), id: ask.id }, as(A.otherGuardian));
    // Saying yes again with another name is a new permission: the quote placed with the old one
    // stays hidden until the editor records the new one.
    const back = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "role" },
      as(A.otherGuardian),
    );
    expect(back.since).not.toBe(yes.since);
    expect((await read()).pages[0]!.sections.map((s) => s.kind)).toEqual(["hero"]);
    const renewed = {
      pages: [
        {
          sections: [
            {
              kind: "quotes",
              items: [
                {
                  quote: { en: "Lina…" },
                  permission: { recordedBy: A.otherGuardian.userID, recordedAt: back.since },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(
      await withTenant(orm, { tenantID: A.tenantId }, (em) => dropWithdrawnQuotes(em, renewed)),
    ).toBe(renewed);
    expect(
      await code(
        marketing.answerQuoteAsk(
          { idempotencyKey: idem(), id: ask.id, answer: "no" },
          as(A.otherGuardian),
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("RLS is fail-closed: no tenant, no rows", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_quote_asks`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});

describe("account erased", () => {
  it("forgets a staff member's profile and a guardian's words; the quote stays off the site", async () => {
    vi.spyOn(notifications, "emitIntents").mockResolvedValue({ delivered: 0, duplicates: 0 });
    const sami = await staffMember(A, "Sami Rahal", "Tennis coach");
    await marketing.saveMyWebsiteProfile(
      { idempotencyKey: idem(), shows: true, showSurname: true, bio: "Loves a long rally." },
      as(sami.auth),
    );
    // The other guardian's ask from above stands at yes: its quote is on the live document.
    const mine = (await marketing.myQuoteAsks(as(A.otherGuardian))).asks.find(
      (x) => x.status === "yes",
    )!;
    expect(mine.since).not.toBeNull();
    const permission = { recordedBy: A.otherGuardian.userID, recordedAt: mine.since };
    const doc = {
      pages: [{ sections: [{ kind: "quotes", items: [{ quote: { en: "…" }, permission }] }] }],
    };
    const orm = await getOrm();
    const read = () =>
      withTenant(orm, { tenantID: A.tenantId }, (em) => dropWithdrawnQuotes(em, doc));
    expect(await read()).toBe(doc);

    const first = await onAccountErasedSiteAsks({ version: 1, userId: A.otherGuardian.userID });
    expect(first.quotes).toBeGreaterThan(0);
    await onAccountErasedSiteAsks({ version: 1, userId: sami.userId });
    // Again (at-least-once delivery): nothing left to change.
    expect(await onAccountErasedSiteAsks({ version: 1, userId: A.otherGuardian.userID })).toEqual({
      profiles: 0,
      asks: 0,
      quotes: 0,
    });

    const after = (await marketing.myQuoteAsks(as(A.otherGuardian))).asks.find(
      (x) => x.id === mine.id,
    )!;
    expect(after).toMatchObject({ quote: ERASED_QUOTE, source: null, status: "withdrawn" });
    expect(JSON.stringify(after)).not.toContain("Lina");
    expect((await read()).pages[0]!.sections).toEqual([]);
    const profile = await marketing.myWebsiteProfile(as(sami.auth));
    expect(profile).toMatchObject({ showSurname: false, bio: "" });
    // Another academy's rows are untouched by A's member (none of theirs were changed).
    expect(
      await withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM site_quote_asks WHERE quote = ?`,
          [ERASED_QUOTE],
        ),
      ),
    ).toEqual([{ n: 0 }]);
  });
});

describe("a consent is a person's own act, and a quote needs its own words (SI19)", () => {
  const names = () => {
    const real = people.guardianChildrenInternal.bind(people);
    vi.spyOn(people, "guardianChildrenInternal").mockImplementation(async (req) => {
      const out = await real({ ...req, userId: undefined });
      return {
        links: out.links
          .filter((l) => l.userId === req.userId)
          .map((l) => ({ ...l, active: true })),
      };
    });
    vi.spyOn(people, "billingNames").mockImplementation(async (req) => ({
      athletes: req.athleteIds.map((id) => ({ id, teamName: "Boys football, U10" })) as never,
      users: req.userIds.map((userId) => ({
        userId,
        name: "Fatima Al Zaabi",
        email: "fatima@example.test",
      })),
    }));
  };
  /** Earlier cases asked these guardians today: age their asks so the daily limit does not apply. */
  const askedLongAgo = async (userId: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_quote_asks SET asked_at = asked_at - interval '3 days'
          WHERE guardian_id = ?::uuid`,
        [fromPublicId("user", userId)],
      ),
    );
  const supportSession = (a: AuthData): AuthData => ({
    ...a,
    actingFor: {
      operatorUserID: newPublicId("user"),
      operatorName: "Support",
      grantID: "sag_test",
      grantScope: "academy",
      sessionID: "ims_test",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  });

  it("the three personal consent writes are refused in a support session and with an API key", async () => {
    vi.spyOn(notifications, "emitIntents").mockResolvedValue({ delivered: 0, duplicates: 0 });
    names();
    await askedLongAgo(A.guardian.userID);
    const ask = await marketing.askSiteQuote(
      { idempotencyKey: idem(), guardianId: A.guardian.userID, quote: "Zayd loves Saturdays." },
      as(A.owner),
    );
    const answer = (a: AuthData) =>
      code(
        marketing.answerQuoteAsk(
          { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "role" },
          as(a),
        ),
      );
    const got = [
      await answer(supportSession(A.guardian)),
      await answer({ ...A.guardian, apiKeyAccess: "write" }),
    ];
    expect(got).toEqual(["permission_denied", "permission_denied"]);
    expect(
      await code(
        marketing.withdrawQuoteAsk(
          { idempotencyKey: idem(), id: ask.id },
          as(supportSession(A.guardian)),
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        marketing.saveMyWebsiteProfile(
          { idempotencyKey: idem(), shows: true },
          as({ ...A.owner, apiKeyAccess: "write" } as AuthData),
        ),
      ),
    ).toBe("permission_denied");
    // Nothing was answered: the guardian's own yes still works.
    expect(await answer(A.guardian)).toBe("ok");
  });

  it("publish needs the ask's yes for exactly those words; an editor's own recorded permission is left alone", async () => {
    vi.spyOn(notifications, "emitIntents").mockResolvedValue({ delivered: 0, duplicates: 0 });
    names();
    const words = "Lina swims a length now, and smiles about it.";
    await askedLongAgo(A.otherGuardian.userID);
    const ask = await marketing.askSiteQuote(
      { idempotencyKey: idem(), guardianId: A.otherGuardian.userID, quote: words },
      as(A.owner),
    );
    const yes = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "short" },
      as(A.otherGuardian),
    );
    const permission = { recordedBy: A.otherGuardian.userID, recordedAt: yes.since };
    const doc = (text: string, p: unknown = permission) => ({
      pages: [{ sections: [{ kind: "quotes", items: [{ quote: { en: text }, permission: p }] }] }],
    });
    const check = async (d: unknown) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) => requireQuotesApproved(d, em));
    await expect(check(doc(words))).resolves.toBeUndefined();
    // Words changed after the yes: refused, naming the quote.
    await expect(check(doc("Lina is the best swimmer in the world."))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // The editor's own permission (no ask behind it) is not this check's business.
    await expect(
      check(
        doc("Anything.", { recordedBy: A.owner.userID, recordedAt: "2026-11-01T10:00:00.000Z" }),
      ),
    ).resolves.toBeUndefined();
    // Taken back: refused again.
    await marketing.withdrawQuoteAsk({ idempotencyKey: idem(), id: ask.id }, as(A.otherGuardian));
    await expect(check(doc(words))).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a changed way of being named is a new permission; a forged one is refused (hr-18)", async () => {
    vi.spyOn(notifications, "emitIntents").mockResolvedValue({ delivered: 0, duplicates: 0 });
    names();
    const words = "Lina counts her laps out loud.";
    await askedLongAgo(A.otherGuardian.userID);
    const ask = await marketing.askSiteQuote(
      { idempotencyKey: idem(), guardianId: A.otherGuardian.userID, quote: words },
      as(A.owner),
    );
    const full = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "full" },
      as(A.otherGuardian),
    );
    const doc = (at: unknown, by: string = A.otherGuardian.userID) => ({
      pages: [
        {
          sections: [
            {
              kind: "quotes",
              items: [{ quote: { en: words }, permission: { recordedBy: by, recordedAt: at } }],
            },
          ],
        },
      ],
    });
    const orm = await getOrm();
    const check = (d: unknown) => withWorldTenant((em) => requireQuotesApproved(d, em));
    const read = <T>(d: T) => withWorldTenant((em) => dropWithdrawnQuotes(em, d));
    function withWorldTenant<R>(fn: (em: Parameters<typeof tid>[0]) => Promise<R>) {
      return withTenant(orm, { tenantID: A.tenantId }, fn);
    }
    const old = doc(full.since);
    await expect(check(old)).resolves.toBeUndefined();
    expect(await read(old)).toBe(old);
    // Yes to yes with another name: the old permission no longer stands, live or at publish.
    const role = await marketing.answerQuoteAsk(
      { idempotencyKey: idem(), id: ask.id, answer: "yes", nameAs: "role" },
      as(A.otherGuardian),
    );
    expect(role.since).not.toBe(full.since);
    expect((await read(old)).pages[0]!.sections).toEqual([]);
    await expect(check(old)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("current agreement"),
    });
    // The editor copies the new attribution and permission: it shows and publishes.
    const renewed = doc(role.since);
    expect(await read(renewed)).toBe(renewed);
    await expect(check(renewed)).resolves.toBeUndefined();
    // A permission with a shifted time written onto the guardian's words is refused and hidden.
    const forged = doc(new Date(Date.parse(role.since!) + 1000).toISOString());
    await expect(check(forged)).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await read(forged)).pages[0]!.sections).toEqual([]);
    // An editor's own permission (a user with no ask here) is untouched.
    const own = doc("2026-11-01T10:00:00.000Z", A.owner.userID);
    await expect(check(own)).resolves.toBeUndefined();
    expect(await read(own)).toBe(own);
  });

  it("erasing a guardian scrubs their words from stored documents and keeps the stub", async () => {
    const orm = await getOrm();
    const userId = A.guardian.userID;
    // The guardian's own yes (given in the test above): its time is the permission the document carries.
    const [own] = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ permission_at: Date }[]>(
        `SELECT permission_at FROM site_quote_asks
          WHERE guardian_id = ?::uuid AND permission_at IS NOT NULL LIMIT 1`,
        [fromPublicId("user", userId)],
      ),
    );
    expect(own).toBeTruthy();
    const permission = {
      recordedBy: userId,
      recordedAt: new Date(own!.permission_at).toISOString(),
    };
    const doc = {
      pages: [
        {
          sections: [
            {
              kind: "quotes",
              items: [
                { quote: { en: "Secret words", ar: "كلمات" }, role: { en: "Parent" }, permission },
                {
                  quote: { en: "Other parent" },
                  permission: { ...permission, recordedBy: "usr_other" },
                },
                {
                  // An editor's own recorded permission, same name but no ask of the erased member behind it.
                  quote: { en: "Another family's approved words" },
                  permission: { recordedBy: userId, recordedAt: "2026-11-02T08:00:00.000Z" },
                },
              ],
            },
          ],
        },
      ],
    };
    const asks = new Set([`${userId}|${permission.recordedAt}`]);
    const scrubbed = withoutGuardianWords(doc, userId, ERASED_QUOTE, asks) as typeof doc;
    expect(scrubbed.pages[0]!.sections[0]!.items[0]).toMatchObject({
      quote: { en: ERASED_QUOTE, ar: ERASED_QUOTE },
      role: { en: ERASED_QUOTE },
      permission,
    });
    expect(scrubbed.pages[0]!.sections[0]!.items[1]).toBe(doc.pages[0]!.sections[0]!.items[1]);
    // Same user id, a permission that is not one of the member's own asks: left alone (W5 b).
    expect(scrubbed.pages[0]!.sections[0]!.items[2]).toBe(doc.pages[0]!.sections[0]!.items[2]);
    expect(withoutGuardianWords(doc, "usr_nobody", ERASED_QUOTE)).toBe(doc);
    // Stored: the draft, the published document and a version are scrubbed by the erasure.
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      const t = tid(em);
      await em.execute(
        `INSERT INTO site_documents (tenant_id, draft, published, version, updated_by, updated_at)
         VALUES (?::uuid, ?::jsonb, ?::jsonb, 1, ?::uuid, now())
         ON CONFLICT (tenant_id) DO UPDATE SET draft = EXCLUDED.draft, published = EXCLUDED.published`,
        [t, JSON.stringify(doc), JSON.stringify(doc), fromPublicId("user", A.owner.userID)],
      );
      await em.execute(
        `INSERT INTO site_versions (tenant_id, id, seq, document, draft_version, published_by, published_at)
         VALUES (?::uuid, 'ver-scrub-1', 9001, ?::jsonb, 1, ?::uuid, now())
         ON CONFLICT DO NOTHING`,
        [t, JSON.stringify(doc), fromPublicId("user", A.owner.userID)],
      );
    });
    // A publish this member scheduled and that still waits goes with the erasure (SI21).
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_publish_schedules (tenant_id, id, status, run_at, document, draft_version, set_by)
         VALUES (?::uuid, 'sps_erasure_test', 'scheduled', now() + interval '1 day', ?::jsonb, 1, ?::uuid)
         ON CONFLICT DO NOTHING`,
        [tid(em), JSON.stringify(doc), fromPublicId("user", userId)],
      ),
    );
    // The live co-editing copy holds the same words (its merged state and its base).
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      await em.execute(
        `INSERT INTO site_live_documents (tenant_id, ydoc_state, size_bytes, draft_version, draft_base, updated_by, updated_at)
         VALUES (?::uuid, ?, 3, 1, ?::jsonb, ?::uuid, now())
         ON CONFLICT (tenant_id) DO UPDATE SET draft_base = EXCLUDED.draft_base`,
        [tid(em), Buffer.from("old"), JSON.stringify(doc), fromPublicId("user", A.owner.userID)],
      );
    });
    const auditSpy = vi.spyOn(auditRecorded, "publish");
    await onAccountErasedSiteAsks({ version: 1, userId });
    // One system audit line for the academy: ids and counts only (follow-up 42).
    const line = auditSpy.mock.calls
      .map((c) => c[0])
      .find((m) => m.action === "site_asks.account_erased" && m.tenantId === A.tenantId);
    auditSpy.mockRestore();
    expect(line).toBeTruthy();
    expect(JSON.stringify(line)).not.toContain("Secret words");
    const live = await withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
      rows: await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_live_documents`),
      version: await em.execute<{ version: number }[]>(`SELECT version FROM site_documents`),
    }));
    const sched = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ status: string }[]>(
        `SELECT status FROM site_publish_schedules WHERE id = 'sps_erasure_test'`,
      ),
    );
    expect(sched[0]?.status).toBe("cancelled");
    // Rebuilt from the scrubbed draft at the next open: the stored copy is gone, the version is raised.
    expect(live.rows[0]!.n).toBe(0);
    expect(live.version[0]!.version).toBe(2);
    const stored = await withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
      docs: await em.execute<{ draft: unknown; published: unknown }[]>(
        `SELECT draft, published FROM site_documents`,
      ),
      versions: await em.execute<{ document: unknown }[]>(
        `SELECT document FROM site_versions WHERE id = 'ver-scrub-1'`,
      ),
    }));
    for (const x of [
      stored.docs[0]!.draft,
      stored.docs[0]!.published,
      stored.versions[0]!.document,
    ])
      expect(JSON.stringify(x)).not.toContain("Secret words");
    expect(JSON.stringify(stored.docs[0]!.published)).toContain(userId);
    // Another family's words, recorded by an editor under the same id, stay.
    expect(JSON.stringify(stored.docs[0]!.draft)).toContain("Another family's approved words");
  });
});

describe("names and the live filter (pure)", () => {
  it("names a guardian as they chose; the role form never names a person", () => {
    const n = { firstName: "Fatima", surname: "Al Zaabi", team: "Boys football, U10" };
    expect(attributionOf("full", n).en).toBe("Fatima Al Zaabi, guardian");
    expect(attributionOf("short", n).en).toBe("Fatima A., guardian");
    expect(attributionOf("role", n)).toMatchObject({
      en: "A guardian, Boys football, U10",
      ar: "وليّ أمر، Boys football, U10",
      ru: "Родитель, Boys football, U10",
    });
    expect(attributionOf("role", { ...n, team: null }).en).toBe("A guardian");
  });

  it("names a guardian in all fifteen languages with the language's own word and comma", () => {
    const n = { firstName: "Fatima", surname: "Al Zaabi", team: null };
    const full = attributionOf("full", n);
    expect(Object.keys(full)).toHaveLength(15);
    expect(full["zh-Hans"]).toBe("Fatima Al Zaabi，家长");
    expect(full.ur).toBe("Fatima Al Zaabi، سرپرست");
    expect(full.hi).toBe("Fatima Al Zaabi, अभिभावक");
    expect(full.de).toBe("Fatima Al Zaabi, Erziehungsberechtigte:r");
    const role = attributionOf("role", { ...n, team: "U10" });
    expect(role.fr).toBe("Responsable légal, U10");
    expect(role["pt-BR"]).toBe("Responsável, U10");
    // Never a name in the role form.
    for (const t of Object.values(role)) expect(t).not.toContain("Fatima");
  });

  it("keeps quotes the editor recorded and drops only a revoked one", () => {
    const keep = { permission: { recordedBy: "usr_editor1", recordedAt: "2026-11-14T08:40:00Z" } };
    const gone = { permission: { recordedBy: "usr_parent1", recordedAt: "2026-11-14T08:40:00Z" } };
    const doc = { pages: [{ sections: [{ kind: "quotes", items: [keep, gone] }] }] };
    const out = withoutRevokedQuotes(doc, new Set(["usr_parent1|2026-11-14T08:40:00.000Z"]));
    expect(out.pages[0]!.sections[0]!.items).toEqual([keep]);
    expect(withoutRevokedQuotes(doc, new Set())).toBe(doc);
  });
});
