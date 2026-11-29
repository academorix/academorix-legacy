import { newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import type { Em } from "../../../../lib/kit/action";
import { auditRecorded } from "../../../audit/src/infra/topics";
import { POLICY_VERSION, type CaseStatus } from "../modules/verification/functions/domain";
import {
  VerificationCaseRow,
  VerificationConsentRow,
  VerificationReviewRow,
} from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * The order of the two generated writes (`POST /verification/cases/:id/consent` and
 * `POST /verification/cases/:id/appeal`) and the two generated reads (`GET /verification/mine`,
 * `GET /verification/cases/:id`), pinned through what a caller and the audit topic can see:
 *
 *   recordConsent:  session (tenant)  ->  input checks (notice version, then locale)
 *                   ->  the case id, its visibility and the subject's own rule (prepare, C-37)
 *                   ->  Idempotency-Key checks and replay lookup
 *                   ->  one transaction (the case again, the closed-case check, the consent row)
 *                   ->  answer. No audit line, ever.
 *   appealCase:     session (tenant)  ->  the case id, its visibility and the subject's own rule
 *                       (prepare, C-37)  ->  Idempotency-Key checks and replay lookup
 *                   ->  one transaction (the case again, the appeal rules, the review row, the
 *                       case moves to needs_review)  ->  one audit line, after the commit  ->  answer
 *
 * Verification has no permission key: who may do what is a rule on the caller's role (owner /
 * admin see every case of the academy), on the row (only the subject consents and appeals) or on
 * the roster (operators, not covered here). Since ACA-830 (C-37: a replay never runs the
 * callback) that row rule is checked in FRONT of the key: the tenant check, for consent the two
 * input checks, then the case id (malformed: the id error, even with no key), its visibility
 * (not_found, no existence leak) and the subject's own rule, then the key; a replay runs nothing, a
 * refusal is not remembered, and consent records no audit line. Any change to how these endpoints
 * are built, by hand or by the service generator, must keep every case here green without
 * editing it. (`openCase`, `requestCheck`, `badges`, `createSession`, the business endpoints, the
 * reviewer console and the webhook are written by hand and are covered by isolation.test.ts,
 * kyb.test.ts and review.test.ts.) Fake users only; no provider is called.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("verification_case_not_found", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const NO_TENANT: Stable = {
  code: "failed_precondition",
  message: "no active tenant; switch tenant first",
  stable: "no_active_tenant",
};
const KEY_REQUIRED: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};
const KEY_INVALID: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
  stable: "idempotency_key_invalid",
};
const BAD_NOTICE: Stable = {
  code: "invalid_argument",
  message: "noticeVersion is malformed",
  stable: "verification_noticeversion_is_malformed",
};
const BAD_LOCALE: Stable = {
  code: "invalid_argument",
  message: "unsupported locale",
  stable: "verification_unsupported_locale",
};
const BAD_ID: Stable = {
  code: "invalid_argument",
  message: "not a verification case id",
  stable: "verification_not_verification_case_id",
};
const NOT_FOUND: Stable = {
  code: "not_found",
  message: "verification case not found",
  stable: "verification_case_not_found",
};
const CLOSED: Stable = {
  code: "failed_precondition",
  message: "this case is closed",
  stable: "verification_this_case_is_closed",
};
const ONLY_SUBJECT_CONSENTS: Stable = {
  code: "permission_denied",
  message: "only the person being verified can consent",
  stable: "verification_only_person_being_verified_can_consent",
};
const ONLY_SUBJECT_APPEALS: Stable = {
  code: "permission_denied",
  message: "only the person being verified can appeal",
  stable: "verification_only_person_being_verified_can_appeal",
};
const appealRefused = (why: string): Stable => ({
  code: "failed_precondition",
  message: `appeal not available (${why})`,
  stable: "verification_appeal_not_available",
});

const DAY = 86_400_000;

interface SeedOptions {
  status?: CaseStatus;
  kind?: "individual" | "organization";
  createdAt?: Date;
  updatedAt?: Date;
}

interface World {
  tenantId: string;
  /** The root ltree label the seeded cases carry (the audit scope). */
  root: string;
  subject: AuthData;
  other: AuthData;
  owner: AuthData;
  admin: AuthData;
  /** Cases, seeded straight into the table (opening one needs the policy and iam). */
  seed: (who: AuthData, opts?: SeedOptions) => Promise<string>;
  /** Put a case in a status, as if a provider or a reviewer had moved it. */
  setStatus: (id: string, status: CaseStatus, updatedAt?: Date) => Promise<void>;
  /** The consent rows of a case, read as the academy. */
  consents: (id: string) => Promise<{ subject: string; purpose: string; notice: string }[]>;
  /** The review rows of a case, read as the academy. */
  reviews: (id: string) => Promise<
    {
      actorKind: string;
      action: string;
      reasonCode: string | null;
      notes: string | null;
      before: string;
      after: string;
    }[]
  >;
  /** The case row as stored. */
  row: (id: string) => Promise<{ status: string; reason: string | null }>;
}

// One tenant per case, so a list or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("vor"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const member = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  const subject = member("guardian", "subject");
  const root = subject.grantedPaths[0]!.split(".")[0]!;
  const asAcademy = async <T>(fn: (em: Em) => Promise<T>) =>
    withTenant(await getOrm(), subject, fn);
  return {
    tenantId: t.tenantId,
    root,
    subject,
    other: member("guardian", "other"),
    owner: member("owner", "owner"),
    admin: member("admin", "admin"),
    seed: async (who, opts = {}) => {
      const id = newPublicId("verificationCase");
      const now = new Date();
      const org = opts.kind === "organization";
      await asAcademy(async (em) => {
        em.create(VerificationCaseRow, {
          id: id as never,
          tenantId: t.tenantId as never,
          subjectKind: org ? "organization" : "individual",
          subjectUserId: (org ? null : who.userID) as never,
          purpose: org ? "business_payouts" : "staff_onboarding",
          country: null,
          rootPath: root,
          policyVersion: POLICY_VERSION,
          status: opts.status ?? "not_started",
          reason: null,
          requestedBy: who.userID as never,
          createdAt: opts.createdAt ?? now,
          updatedAt: opts.updatedAt ?? now,
          verifiedAt: opts.status === "verified" ? now : null,
          expiresAt: null,
          attemptAllowance: 3,
          escalatedAt: null,
        });
        await em.flush();
      });
      return id;
    },
    setStatus: async (id, status, updatedAt) =>
      asAcademy(async (em) => {
        const c = await em.findOneOrFail(VerificationCaseRow, { id: id as never });
        c.status = status;
        c.updatedAt = updatedAt ?? new Date();
        await em.flush();
      }),
    consents: async (id) =>
      asAcademy(async (em) =>
        (await em.find(VerificationConsentRow, { caseId: id as never })).map((r) => ({
          subject: r.subjectUserId as string,
          purpose: r.purpose,
          notice: `${r.noticeVersion}/${r.locale}/${r.withdrawnAt ? "withdrawn" : "live"}`,
        })),
      ),
    reviews: async (id) =>
      asAcademy(async (em) =>
        (await em.find(VerificationReviewRow, { caseId: id as never })).map((r) => ({
          actorKind: r.actorKind,
          action: r.action,
          reasonCode: r.reasonCode ?? null,
          notes: r.notes ?? null,
          before: r.statusBefore,
          after: r.statusAfter,
        })),
      ),
    row: async (id) =>
      asAcademy(async (em) => {
        const c = await em.findOneOrFail(VerificationCaseRow, { id: id as never });
        return { status: c.status, reason: c.reason ?? null };
      }),
  };
}

const consent = (
  id: string,
  key: string,
  over: { noticeVersion?: string; locale?: string } = {},
) => ({
  id,
  idempotencyKey: key,
  noticeVersion: over.noticeVersion ?? "v1",
  locale: over.locale ?? "en",
});

describe("order of the verification consent and appeal writes and the case reads", () => {
  const audits = vi.spyOn(auditRecorded, "publish");

  // Block bodies: a function returned from a hook is run by Vitest as its teardown,
  // and mockClear() returns the spy (called without `this`, the real publish throws).
  beforeAll(() => {
    audits.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
  });

  /** The verification audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("verification_") &&
          (!action || m.action === action),
      );

  // recordConsent

  it("O1 the tenant, then the notice version, then the locale, are checked before the key", async () => {
    const w = await world();
    const id = await w.seed(w.subject);

    // No academy entered: the tenant error wins over bad input, on a write and on a read.
    const noTenant = authAs({ tenantID: null, name: "nowhere" });
    expect(
      await failure(
        verification.recordConsent(consent(id, noKey, { noticeVersion: "bad version" }), {
          authData: noTenant,
        }),
      ),
    ).toEqual(NO_TENANT);

    // A malformed notice version, with no key and with a key of the wrong shape: the input
    // error, never the key message.
    for (const key of [noKey, "short"])
      expect(
        await failure(
          verification.recordConsent(consent(id, key, { noticeVersion: "bad version" }), {
            authData: w.subject,
          }),
        ),
      ).toEqual(BAD_NOTICE);
    // Too long (41 characters) is malformed too.
    expect(
      await failure(
        verification.recordConsent(consent(id, noKey, { noticeVersion: "v".repeat(41) }), {
          authData: w.subject,
        }),
      ),
    ).toEqual(BAD_NOTICE);

    // A bad locale, no key: the locale error.
    expect(
      await failure(
        verification.recordConsent(consent(id, noKey, { locale: "fr" }), { authData: w.subject }),
      ),
    ).toEqual(BAD_LOCALE);

    // Both bad: the notice version is checked first.
    expect(
      await failure(
        verification.recordConsent(
          consent(id, noKey, { noticeVersion: "bad version", locale: "fr" }),
          { authData: w.subject },
        ),
      ),
    ).toEqual(BAD_NOTICE);

    // The input checks need no row: an unknown, even a malformed, case id gets the input error.
    expect(
      await failure(
        verification.recordConsent(consent("not-an-id", noKey, { locale: "fr" }), {
          authData: w.subject,
        }),
      ),
    ).toEqual(BAD_LOCALE);

    expect(await w.consents(id)).toHaveLength(0);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O2 with good input the case is checked next (C-37), then the key", async () => {
    const w = await world();
    const id = await w.seed(w.subject);

    // The subject's own case: the key errors.
    expect(
      await failure(verification.recordConsent(consent(id, noKey), { authData: w.subject })),
    ).toEqual(KEY_REQUIRED);
    expect(
      await failure(verification.recordConsent(consent(id, "short"), { authData: w.subject })),
    ).toEqual(KEY_INVALID);
    // A case nobody holds: not_found, whatever the key.
    for (const key of [noKey, "short"])
      expect(
        await failure(
          verification.recordConsent(consent(newPublicId("verificationCase"), key), {
            authData: w.subject,
          }),
        ),
      ).toEqual(NOT_FOUND);
    expect(await w.consents(id)).toHaveLength(0);
  });

  it("O3 the case id is checked in front of the key (C-37): a malformed id is the id error", async () => {
    const w = await world();

    // Malformed id, with no key and with a key: the id error.
    expect(
      await failure(
        verification.recordConsent(consent("not-an-id", noKey), { authData: w.subject }),
      ),
    ).toEqual(BAD_ID);
    expect(
      await failure(
        verification.recordConsent(consent("not-an-id", idem()), { authData: w.subject }),
      ),
    ).toEqual(BAD_ID);
    // An id of another kind is malformed too.
    expect(
      await failure(
        verification.recordConsent(consent(newPublicId("athlete"), idem()), {
          authData: w.subject,
        }),
      ),
    ).toEqual(BAD_ID);

    // A well-formed id nobody holds, and another member's case: the same not_found for both
    // (no existence leak). Another academy's case reads the same.
    const theirs = await w.seed(w.other);
    const elsewhere = await world();
    const foreign = await elsewhere.seed(elsewhere.subject);
    for (const id of [newPublicId("verificationCase"), theirs, foreign])
      expect(
        await failure(verification.recordConsent(consent(id, idem()), { authData: w.subject })),
      ).toEqual(NOT_FOUND);
    expect(await w.consents(theirs)).toHaveLength(0);
    expect(await elsewhere.consents(foreign)).toHaveLength(0);
  });

  it("O4 the subject's own rule comes before the closed-case check", async () => {
    const w = await world();
    const open = await w.seed(w.subject);
    const closed = await w.seed(w.subject, { status: "verified" });

    // An owner and an admin SEE the subject's case but may not consent for them; on a closed case
    // they still get the rule, not the closed error.
    for (const who of [w.owner, w.admin])
      for (const id of [open, closed])
        expect(
          await failure(verification.recordConsent(consent(id, idem()), { authData: who })),
        ).toEqual(ONLY_SUBJECT_CONSENTS);

    // The subject on a closed case: the closed error.
    expect(
      await failure(verification.recordConsent(consent(closed, idem()), { authData: w.subject })),
    ).toEqual(CLOSED);

    expect(await w.consents(open)).toHaveLength(0);
    expect(await w.consents(closed)).toHaveLength(0);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O5 consent writes one row and answers the case, with NO audit line", async () => {
    const w = await world();
    const id = await w.seed(w.subject);

    const done = await verification.recordConsent(
      consent(id, idem(), { noticeVersion: "2026-11.a", locale: "ar" }),
      { authData: w.subject },
    );
    expect(done).toMatchObject({
      id,
      purpose: "staff_onboarding",
      status: "not_started",
      consented: true,
      attempts: 0,
    });
    expect(await w.consents(id)).toEqual([
      { subject: w.subject.userID, purpose: "staff_onboarding", notice: "2026-11.a/ar/live" },
    ]);
    // Consent never changes the case itself.
    expect(await w.row(id)).toEqual({ status: "not_started", reason: null });
    // Pins `audit: null` in the declaration: not one verification audit line for a consent.
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O6 a replay returns the first answer and runs nothing", async () => {
    const w = await world();
    const id = await w.seed(w.subject);
    const key = idem();

    const first = await verification.recordConsent(consent(id, key), { authData: w.subject });
    expect(first.consented).toBe(true);
    expect(await w.consents(id)).toHaveLength(1);

    // Same caller, same key: the same body and no second row.
    expect(await verification.recordConsent(consent(id, key), { authData: w.subject })).toEqual(
      first,
    );
    expect(await w.consents(id)).toHaveLength(1);

    // The case is closed behind the endpoint's back: the stored answer is still served (the replay
    // runs nothing), and a new key then meets the closed case.
    await w.setStatus(id, "verified");
    expect(await verification.recordConsent(consent(id, key), { authData: w.subject })).toEqual(
      first,
    );
    expect(
      await failure(verification.recordConsent(consent(id, idem()), { authData: w.subject })),
    ).toEqual(CLOSED);
    expect(await w.consents(id)).toHaveLength(1);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O7 a refusal is not remembered, and a stored answer is never served to another caller", async () => {
    const w = await world();
    const id = await w.seed(w.subject, { status: "verified" });
    const key = idem();

    // Refused (closed), then the case is reopened directly: the same key now runs the write.
    expect(
      await failure(verification.recordConsent(consent(id, key), { authData: w.subject })),
    ).toEqual(CLOSED);
    await w.setStatus(id, "not_started");
    const done = await verification.recordConsent(consent(id, key), { authData: w.subject });
    expect(done.consented).toBe(true);
    expect(await w.consents(id)).toHaveLength(1);

    // Another member sending the key of a stored answer is refused, not served that body.
    expect(
      await failure(verification.recordConsent(consent(id, key), { authData: w.other })),
    ).toEqual(NOT_FOUND);
    // So is an owner (they see the case, they may not consent for it).
    expect(
      await failure(verification.recordConsent(consent(id, key), { authData: w.owner })),
    ).toEqual(ONLY_SUBJECT_CONSENTS);
    expect(await w.consents(id)).toHaveLength(1);
  });

  it("O8 the op is per case: one key used for two cases runs twice", async () => {
    const w = await world();
    const one = await w.seed(w.subject);
    const two = await w.seed(w.subject);
    const key = idem();

    expect((await verification.recordConsent(consent(one, key), { authData: w.subject })).id).toBe(
      one,
    );
    expect((await verification.recordConsent(consent(two, key), { authData: w.subject })).id).toBe(
      two,
    );
    expect(await w.consents(one)).toHaveLength(1);
    expect(await w.consents(two)).toHaveLength(1);
  });

  // appealCase

  it("O9 the tenant, then the case and the subject's own rule (C-37), then the key", async () => {
    const w = await world();
    const rejected = await w.seed(w.subject, { status: "rejected" });

    // No academy entered: the tenant error, with no key.
    expect(
      await failure(
        verification.appealCase(
          { id: rejected, idempotencyKey: noKey },
          { authData: authAs({ tenantID: null, name: "nowhere" }) },
        ),
      ),
    ).toEqual(NO_TENANT);

    // The subject's own case, no key or a bad key: the key errors.
    expect(
      await failure(
        verification.appealCase({ id: rejected, idempotencyKey: noKey }, { authData: w.subject }),
      ),
    ).toEqual(KEY_REQUIRED);
    expect(
      await failure(
        verification.appealCase({ id: rejected, idempotencyKey: "short" }, { authData: w.subject }),
      ),
    ).toEqual(KEY_INVALID);
    // An unknown case and a malformed id are refused in front of the key, whatever the key.
    for (const key of [noKey, "short"]) {
      expect(
        await failure(
          verification.appealCase(
            { id: newPublicId("verificationCase"), idempotencyKey: key },
            { authData: w.subject },
          ),
        ),
      ).toEqual(NOT_FOUND);
      expect(
        await failure(
          verification.appealCase(
            { id: "not-an-id", idempotencyKey: key },
            { authData: w.subject },
          ),
        ),
      ).toEqual(BAD_ID);
    }

    // With a valid key: malformed, then not found.
    expect(
      await failure(
        verification.appealCase(
          { id: "not-an-id", idempotencyKey: idem() },
          { authData: w.subject },
        ),
      ),
    ).toEqual(BAD_ID);
    expect(
      await failure(
        verification.appealCase(
          { id: newPublicId("verificationCase"), idempotencyKey: idem() },
          { authData: w.subject },
        ),
      ),
    ).toEqual(NOT_FOUND);
    // Another member's case: the same not_found (no existence leak).
    expect(
      await failure(
        verification.appealCase({ id: rejected, idempotencyKey: idem() }, { authData: w.other }),
      ),
    ).toEqual(NOT_FOUND);

    expect(await w.reviews(rejected)).toHaveLength(0);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O10 the rules run in order inside the transaction, and a refusal leaves no row and no audit line", async () => {
    const w = await world();
    const rejected = await w.seed(w.subject, { status: "rejected" });
    const verified = await w.seed(w.subject, { status: "verified" });
    const stale = await w.seed(w.subject, {
      status: "rejected",
      updatedAt: new Date(Date.now() - 40 * DAY),
    });

    // An owner sees the subject's case but may not appeal for them (the rule, before the appeal rules).
    expect(
      await failure(
        verification.appealCase({ id: rejected, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(ONLY_SUBJECT_APPEALS);
    expect(
      await failure(
        verification.appealCase({ id: verified, idempotencyKey: idem() }, { authData: w.admin }),
      ),
    ).toEqual(ONLY_SUBJECT_APPEALS);

    // The subject: a case that was not rejected, then one rejected too long ago.
    expect(
      await failure(
        verification.appealCase({ id: verified, idempotencyKey: idem() }, { authData: w.subject }),
      ),
    ).toEqual(appealRefused("not_rejected"));
    expect(
      await failure(
        verification.appealCase({ id: stale, idempotencyKey: idem() }, { authData: w.subject }),
      ),
    ).toEqual(appealRefused("window_closed"));

    for (const id of [rejected, verified, stale]) expect(await w.reviews(id)).toHaveLength(0);
    expect(await w.row(rejected)).toEqual({ status: "rejected", reason: null });
    expect(await w.row(verified)).toEqual({ status: "verified", reason: null });
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O11 an appeal moves the case to needs_review, writes one review row and audits once, after the commit", async () => {
    const w = await world();
    const id = await w.seed(w.subject, { status: "rejected" });
    const key = idem();

    // The audit is published after the transaction committed: when the line goes out, the review
    // row is already readable from another connection.
    let seenAtPublish = -1;
    audits.mockImplementationOnce(async () => {
      seenAtPublish = (await w.reviews(id)).length;
      return "recorded";
    });
    const done = await verification.appealCase(
      { id, idempotencyKey: key },
      { authData: w.subject },
    );
    expect(done).toMatchObject({ id, status: "needs_review", reason: "manual_review_required" });
    expect(seenAtPublish).toBe(1);

    expect(await w.row(id)).toEqual({ status: "needs_review", reason: "manual_review_required" });
    expect(await w.reviews(id)).toEqual([
      {
        actorKind: "subject",
        action: "appeal",
        reasonCode: null,
        notes: null,
        before: "rejected",
        after: "needs_review",
      },
    ]);

    const appealed = lines(w.tenantId, "verification_case.appealed");
    expect(appealed).toHaveLength(1);
    expect(appealed[0]).toMatchObject({
      action: "verification_case.appealed",
      tenantId: w.tenantId,
      scopePath: w.root,
      idempotencyKey: key,
      target: { type: "verification_case", id },
      changes: [{ field: "status", before: "rejected", after: "needs_review", class: "public" }],
    });
    expect(appealed[0]!.actor.name).toBe("subject");
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O12 a replay answers the first body and runs nothing; the second appeal needs a new key and is refused", async () => {
    const w = await world();
    const id = await w.seed(w.subject, { status: "rejected" });
    const key = idem();

    const first = await verification.appealCase(
      { id, idempotencyKey: key },
      { authData: w.subject },
    );
    expect(
      await verification.appealCase({ id, idempotencyKey: key }, { authData: w.subject }),
    ).toEqual(first);
    expect(await w.reviews(id)).toHaveLength(1);
    expect(lines(w.tenantId, "verification_case.appealed")).toHaveLength(1);

    // Another member sending the stored key is not served the subject's body.
    expect(
      await failure(verification.appealCase({ id, idempotencyKey: key }, { authData: w.other })),
    ).toEqual(NOT_FOUND);

    // Rejected again (a reviewer's decision, here put straight in the table): the appeal count
    // is what refuses a second appeal, not the status.
    await w.setStatus(id, "rejected");
    expect(
      await failure(
        verification.appealCase({ id, idempotencyKey: idem() }, { authData: w.subject }),
      ),
    ).toEqual(appealRefused("already_appealed"));
    expect(await w.reviews(id)).toHaveLength(1);
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O13 the op is per case: one key used for two cases appeals twice", async () => {
    const w = await world();
    const one = await w.seed(w.subject, { status: "rejected" });
    const two = await w.seed(w.subject, { status: "rejected" });
    const key = idem();

    expect(
      (await verification.appealCase({ id: one, idempotencyKey: key }, { authData: w.subject })).id,
    ).toBe(one);
    expect(
      (await verification.appealCase({ id: two, idempotencyKey: key }, { authData: w.subject })).id,
    ).toBe(two);
    expect(await w.reviews(one)).toHaveLength(1);
    expect(await w.reviews(two)).toHaveLength(1);
    expect(
      lines(w.tenantId, "verification_case.appealed")
        .map((m) => m.target.id)
        .sort(),
    ).toEqual([one, two].sort());
  });

  // reads

  it("O14 getCase: the tenant, then the id, then the row rule, all inside one read", async () => {
    const w = await world();
    const id = await w.seed(w.subject);
    const elsewhere = await world();

    expect(
      await failure(
        verification.getCase({ id: "not-an-id" }, { authData: authAs({ tenantID: null }) }),
      ),
    ).toEqual(NO_TENANT);
    expect(
      await failure(verification.getCase({ id: "not-an-id" }, { authData: w.subject })),
    ).toEqual(BAD_ID);

    // The subject and the academy's owner / admin read it; another member and another academy's
    // owner get not_found, the same answer as for an unknown case.
    for (const who of [w.subject, w.owner, w.admin])
      expect(await verification.getCase({ id }, { authData: who })).toMatchObject({
        id,
        status: "not_started",
        consented: false,
      });
    for (const who of [w.other, elsewhere.owner])
      expect(await failure(verification.getCase({ id }, { authData: who }))).toEqual(NOT_FOUND);
    expect(
      await failure(
        verification.getCase({ id: newPublicId("verificationCase") }, { authData: w.owner }),
      ),
    ).toEqual(NOT_FOUND);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O15 myCases: only the caller's own individual cases, newest first, at most 20, no provider detail", async () => {
    const w = await world();
    const base = Date.UTC(2026, 0, 1);
    const mine: string[] = [];
    for (let i = 0; i < 21; i++)
      mine.push(
        await w.seed(w.subject, {
          status: i % 2 === 0 ? "verified" : "cancelled",
          createdAt: new Date(base + i * DAY),
        }),
      );
    await w.seed(w.other);
    // The academy's business (organization) case has no subject user and never appears here.
    await w.seed(w.owner, { kind: "organization" });

    const list = await verification.myCases({ authData: w.subject });
    // The 21 seeded, newest first, cut at 20: the oldest one is the one left out.
    expect(list.items.map((c) => c.id)).toEqual(mine.slice(1).reverse());
    for (const c of list.items)
      expect(Object.keys(c).sort()).toEqual([
        "attempts",
        "attemptsLeft",
        "consented",
        "createdAt",
        "id",
        "policyVersion",
        "purpose",
        "reason",
        "status",
        "verifiedAt",
      ]);

    // The owner has no case of their own (the business case has no subject user), and the other
    // member sees only theirs.
    expect((await verification.myCases({ authData: w.owner })).items).toHaveLength(0);
    expect((await verification.myCases({ authData: w.other })).items).toHaveLength(1);
    expect(await failure(verification.myCases({ authData: authAs({ tenantID: null }) }))).toEqual(
      NO_TENANT,
    );
    expect(lines(w.tenantId)).toHaveLength(0);
  });
});
