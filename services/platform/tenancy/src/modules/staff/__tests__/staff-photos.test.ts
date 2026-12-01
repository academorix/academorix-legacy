import { STAFF_PHOTO_NOTICE_VERSION, stableCodeIn } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type * as EncoreLog from "encore.dev/log";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, iam, identity, settings, tenancy } from "~encore/clients";

import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { FileRow } from "../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../files/src/database/orm";
import { getOrm as iamOrm } from "../../../../../iam/src/database/orm";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { getOrm } from "../../../database/orm";
import {
  LEAVER_CHECK_LAG_MS,
  LEAVER_CHECK_LOG_FIELDS,
} from "../../tenancy/actions/staff-photo-leaver-window";
import {
  MAX_LINK_USER_IDS,
  _resetStaffPhotoLinks,
  _staffPhotoRace,
  checkStaffPhotoLeavers,
  onStaffPhotoAccountErased,
  onStaffPhotoGrantChanged,
  sweepStaffPhotoPurge,
  type StaffPhotoRacePoint,
} from "../actions/staff-photos.action";

/*
 * Staff official photos (staff-photos.ts) against the real handlers: submit (own uploads only, a
 * staff role, a record made for a founding owner), the review queue, approve / reject / withdraw,
 * the optimistic check, the self-approval rule, links (never a waiting photo, never a guardian,
 * at most 200 ids), leavers and the 30-day purge, account erasure, a reviewer adding a photo on a
 * staff member's behalf, `adminStaff.officialPhoto`, the audit (no file id ever) and block mode
 * through safety's vetting gate. Tenant isolation is in isolation.test.ts.
 */

/*
 * ACA-2935 r2: every log line is captured (and still written: the real logger runs too), so the
 * leaver check's tests can prove a run logs counts only, never a name or an id. `vi.mock` is
 * hoisted above the imports; plain functions, so `vi.restoreAllMocks` leaves them in place.
 */
const logged = vi.hoisted(() => [] as { level: string; msg: unknown; fields: unknown }[]);
vi.mock("encore.dev/log", async (importOriginal) => {
  const real = await importOriginal<typeof EncoreLog>();
  const tap =
    (level: "trace" | "debug" | "info" | "warn" | "error") =>
    (msg: unknown, fields?: unknown, ...rest: unknown[]) => {
      logged.push({ level, msg, fields });
      return (real[level] as (...a: unknown[]) => void)(msg, fields, ...rest);
    };
  return {
    ...real,
    trace: tap("trace"),
    debug: tap("debug"),
    info: tap("info"),
    warn: tap("warn"),
    error: tap("error"),
  };
});

const DAY = 86_400_000;
const as = (a: AuthData) => ({ authData: a });

async function fail(
  p: Promise<unknown>,
): Promise<{ code: string; stable?: string; message: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; details?: unknown; message?: string };
    return {
      code: err.code ?? String(e),
      stable: stableCodeIn(err.details),
      message: err.message ?? "",
    };
  }
  return { code: "ok", message: "" };
}

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, owner };
}
type Academy = Awaited<ReturnType<typeof academy>>;

/** The member acknowledges the staff photo notice line (ACA-683) in their academy. */
const acknowledgeNotice = (who: AuthData, value: string = STAFF_PHOTO_NOTICE_VERSION) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "user", key: "staff.photo.noticeAcknowledged", value },
    as(who),
  );

/**
 * A real member with a real role grant at the root (iam answers about them), and their AuthData.
 * They have acknowledged the staff photo notice line (ACA-683) unless `acknowledged` is false, so
 * the suite's family reads see approved photos as before the notice gate.
 */
async function member(
  t: Academy,
  role: string,
  name: string,
  userId = newPublicId("user"),
  acknowledged = true,
) {
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  const g = await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: t.rootScopeId },
    as(t.owner),
  );
  const auth = authAs({
    tenantID: t.tenantId,
    userID: userId,
    grants: [grant(role, t.rootPath)],
    name,
  });
  if (acknowledged) await acknowledgeNotice(auth);
  return { userId, grantId: g.id, auth };
}

/** An upload by `who`, marked as the scanner and the deriver would leave it. */
async function upload(
  who: AuthData,
  o: { purpose?: string; mime?: string; state?: "clean" | "scanning" } = {},
): Promise<string> {
  const mime = o.mime ?? "image/png";
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: o.purpose ?? "staff_official_photo",
      name: mime === "application/pdf" ? "cv.pdf" : "me.png",
      mime,
      sizeBytes: 4,
    },
    as(who),
  );
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = o.state ?? "clean";
    row.variants =
      (o.state ?? "clean") === "clean" && mime.startsWith("image/") ? ["256", "1024"] : [];
  });
  return r.file.id;
}

const fileExists = async (who: AuthData, id: string) =>
  (await files.fileInfo({ fileIds: [id] }, as(who))).files.length === 1;

const links = async (who: AuthData, userIds: string[], size?: "256" | "1024") =>
  (await tenancy.staffPhotoLinks({ userIds, ...(size ? { size } : {}) }, as(who))).links;

const submit = (who: AuthData, fileId: string | null) =>
  tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId }, as(who));

const review = (
  who: AuthData,
  staffId: string,
  pendingFileId: string,
  decision: "approve" | "reject",
  reason?: string,
) =>
  tenancy.reviewStaffPhoto(
    { idempotencyKey: idem(), staffId, pendingFileId, decision, ...(reason ? { reason } : {}) },
    as(who),
  );

const queue = (who: AuthData, status?: "needed" | "pending" | "approved" | "all") =>
  tenancy.staffPhotoQueue(status ? { status } : {}, as(who));

const grantMsg = (t: Academy, kind: "given" | "revoked", userId: string, role: string) => ({
  version: 1 as const,
  dedupeKey: `test:${newPublicId("event")}`,
  tenantId: t.tenantId,
  kind,
  grantId: newPublicId("grant"),
  userId,
  role,
  permission: null,
  scopePath: t.rootPath,
  occurredAt: new Date().toISOString(),
});

const rowCount = async (t: Academy, userId: string) =>
  withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM staff_official_photos WHERE user_id = ?::uuid`,
      [fromPublicId("user", userId)],
    );
    return r!.n;
  });

let A: Academy;
let admin: Awaited<ReturnType<typeof member>>;
let desk: Awaited<ReturnType<typeof member>>;
let guardianA: AuthData;

beforeAll(async () => {
  A = await academy("sph");
  admin = await member(A, "admin", "Adam Admin");
  desk = await member(A, "front_desk", "Dina Desk");
  guardianA = authAs({
    tenantID: A.tenantId,
    grants: [grant("guardian", A.rootPath)],
    name: "Gina",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  _staffPhotoRace.at = undefined;
});

describe("adding one's own photo", () => {
  it("refuses a wrong purpose, another person's file and a non-image", async () => {
    const wrongPurpose = await upload(desk.auth, { purpose: "profile_photo" });
    expect(await fail(submit(desk.auth, wrongPurpose))).toMatchObject({
      code: "invalid_argument",
      stable: "tenancy_choose_photo_uploaded_as_staff_photo",
    });
    const someoneElses = await upload(admin.auth);
    expect(await fail(submit(desk.auth, someoneElses))).toMatchObject({
      code: "not_found",
      stable: "tenancy_file_not_found",
    });
    const pdf = await upload(desk.auth, { mime: "application/pdf" });
    expect(await fail(submit(desk.auth, pdf))).toMatchObject({ code: "invalid_argument" });
    // Nothing was attached or recorded.
    expect((await tenancy.myStaffPhoto(as(desk.auth))).status).toBe("missing");
  });

  it("a guardian (or an athlete's own login) is refused", async () => {
    const f = await upload(guardianA);
    expect(await fail(submit(guardianA, f))).toMatchObject({
      code: "permission_denied",
      stable: "tenancy_no_staff_role_in_this_academy",
    });
    const athlete = authAs({ tenantID: A.tenantId, grants: [grant("athlete", A.rootPath)] });
    expect((await fail(submit(athlete, await upload(athlete)))).code).toBe("permission_denied");
    expect((await tenancy.myStaffPhoto(as(guardianA))).eligible).toBe(false);
  });

  it("a founding owner without a staff record gets one on the first photo", async () => {
    const founder = (await member(A, "owner", "Fatima Founder")).auth;
    const before = await tenancy.myStaffPhoto(as(founder));
    expect(before).toMatchObject({
      eligible: true,
      staffId: null,
      status: "missing",
      mode: "warn",
    });
    const mine = await submit(founder, await upload(founder));
    expect(mine.staffId).toMatch(/^stf_/);
    expect(mine.status).toBe("pending");
    expect(mine.pending).toMatchObject({ state: "ready" });
    expect(mine.pending!.url).toBeTruthy();
    const { staff } = await tenancy.adminStaff(as(A.owner));
    const row = staff.find((s) => s.staff.id === mine.staffId);
    expect(row?.staff.displayName).toBe("Fatima Founder");
    expect(row?.staff.title).toBe("admin");
    expect(row?.officialPhoto).toEqual({ status: "pending", hasApproved: false });
  });
});

describe("review, links and the audit", () => {
  let staffId: string;
  let first: string;

  it("approve: the photo shows; a new one waits while the old one keeps showing", async () => {
    first = await upload(desk.auth);
    staffId = (await submit(desk.auth, first)).staffId!;
    // Waiting: never handed out.
    expect(await links(guardianA, [desk.userId])).toEqual([]);
    const q = await queue(admin.auth, "pending");
    const row = q.rows.find((r) => r.staffId === staffId)!;
    expect(row).toMatchObject({ status: "pending", hasApproved: false, pendingFileId: first });
    expect(row.pendingUrl).toBeTruthy();
    expect(q.counts.pending).toBeGreaterThanOrEqual(1);

    const audits = vi.spyOn(auditRecorded, "publish");
    const approved = await review(admin.auth, staffId, first, "approve");
    expect(approved).toMatchObject({ status: "approved", hasApproved: true, pendingFileId: null });
    expect(approved.approvedUrl).toBeTruthy();

    const shown = await links(guardianA, [desk.userId]);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ userId: desk.userId, staffId });
    expect(shown[0]!.url).toBeTruthy();
    expect(new Date(shown[0]!.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const second = await upload(desk.auth);
    const mine = await submit(desk.auth, second);
    expect(mine.status).toBe("pending");
    expect(mine.approved?.url).toBeTruthy();
    // Families still get the approved photo, never the waiting one.
    const still = await links(guardianA, [desk.userId]);
    expect(still).toHaveLength(1);
    // Every call signs its own link (its own date and signature, five minutes), so two links to one photo are never
    // equal as text; what a link names is its path, which ends in the copy's size. Compare the OBJECT: the family
    // still gets the approved photo (the one it was shown before), and not the waiting one.
    const objectOf = (url: string) => new URL(url).pathname.replace(/\/v\/\d+$/, "");
    expect(objectOf(still[0]!.url)).toBe(objectOf(shown[0]!.url));
    const waiting = (await queue(admin.auth, "pending")).rows.find((r) => r.staffId === staffId)!;
    expect(waiting).toMatchObject({ pendingFileId: second });
    expect(objectOf(still[0]!.url)).not.toBe(objectOf(waiting.pendingUrl!));

    // Approving the new one swaps it in and deletes the old file.
    await review(admin.auth, staffId, second, "approve");
    expect(await fileExists(admin.auth, first)).toBe(false);
    expect(await fileExists(admin.auth, second)).toBe(true);
    first = second;

    const actions = audits.mock.calls.map(([m]) => m.action);
    expect(actions).toEqual(
      expect.arrayContaining(["staff_photo.approved", "staff_photo.submitted"]),
    );
    for (const [m] of audits.mock.calls.filter(([mInner]) =>
      mInner.action.startsWith("staff_photo."),
    ))
      expect(JSON.stringify(m.changes)).not.toMatch(/fil_/);
    const approve = audits.mock.calls.find(([m]) => m.action === "staff_photo.approved")![0];
    expect(approve.changes).toContainEqual(
      expect.objectContaining({ field: "status", before: "pending", after: "approved" }),
    );
    expect(approve.changes).toContainEqual(
      expect.objectContaining({ field: "selfApproved", after: false }),
    );
  });

  it("a link still good for more than 30 seconds is handed out again; a forgotten one is signed anew (PL-6)", async () => {
    // The approved photo of `desk` (the test above approved the first one).
    _resetStaffPhotoLinks();
    const one = (await links(guardianA, [desk.userId]))[0]!;
    const two = (await links(guardianA, [desk.userId]))[0]!;
    // Same link and the same expiry: the screen refresh did not sign again.
    expect(two.url).toBe(one.url);
    expect(two.expiresAt).toBe(one.expiresAt);
    // It is still a short link: five minutes at most.
    expect(new Date(one.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000 + 2000);
    // Forgotten (or expired), it is signed again.
    // (The local bucket's links carry no time, so the new expiry is what shows it.)
    await new Promise((r) => setTimeout(r, 10));
    _resetStaffPhotoLinks();
    expect((await links(guardianA, [desk.userId]))[0]!.expiresAt).not.toBe(one.expiresAt);
  });

  it("reject needs a reason and deletes the waiting file; the approved photo stays", async () => {
    const waiting = await upload(desk.auth);
    await submit(desk.auth, waiting);
    expect(await fail(review(admin.auth, staffId, waiting, "reject"))).toMatchObject({
      code: "invalid_argument",
      stable: "tenancy_staff_photo_reason_needed",
    });
    expect(await fail(review(admin.auth, staffId, waiting, "reject", "no"))).toMatchObject({
      code: "invalid_argument",
    });
    const audits = vi.spyOn(auditRecorded, "publish");
    const out = await review(admin.auth, staffId, waiting, "reject", "Face not visible");
    expect(out).toMatchObject({
      status: "approved",
      hasApproved: true,
      rejection: { reason: "Face not visible" },
    });
    expect(await fileExists(admin.auth, waiting)).toBe(false);
    expect(await links(guardianA, [desk.userId])).toHaveLength(1);
    const rejected = audits.mock.calls.find(([m]) => m.action === "staff_photo.rejected")![0];
    expect(rejected.reason).toBe("Face not visible");
    expect(JSON.stringify(rejected)).not.toMatch(/fil_/);
    const mine = await tenancy.myStaffPhoto(as(desk.auth));
    expect(mine.rejection?.reason).toBe("Face not visible");
  });

  it("withdraw removes the waiting photo; the owner can't remove the approved one", async () => {
    const waiting = await upload(desk.auth);
    await submit(desk.auth, waiting);
    const audits = vi.spyOn(auditRecorded, "publish");
    const mine = await submit(desk.auth, null);
    expect(mine.pending).toBeNull();
    expect(mine.status).toBe("approved");
    expect(await fileExists(admin.auth, waiting)).toBe(false);
    expect(audits.mock.calls.map(([m]) => m.action)).toContain("staff_photo.withdrawn");
    // A second withdraw has nothing to do and leaves the approved photo alone.
    expect((await submit(desk.auth, null)).approved?.url).toBeTruthy();
  });

  it("an outdated pendingFileId is refused", async () => {
    const older = await upload(desk.auth);
    await submit(desk.auth, older);
    const newer = await upload(desk.auth);
    await submit(desk.auth, newer);
    expect(await fileExists(admin.auth, older)).toBe(false);
    expect(await fail(review(admin.auth, staffId, older, "approve"))).toMatchObject({
      code: "failed_precondition",
      stable: "tenancy_staff_photo_changed",
    });
    await submit(desk.auth, null);
  });

  it("a photo still being checked can't be approved", async () => {
    const scanning = await upload(desk.auth, { state: "scanning" });
    const mine = await submit(desk.auth, scanning);
    expect(mine.pending).toMatchObject({ state: "checking", url: null });
    expect(await fail(review(admin.auth, staffId, scanning, "approve"))).toMatchObject({
      code: "failed_precondition",
      stable: "tenancy_staff_photo_still_checking",
    });
    await submit(desk.auth, null);
  });

  it("someone without staff.photos.review gets permission_denied", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect((await fail(queue(coach))).code).toBe("permission_denied");
    expect((await fail(queue(desk.auth))).code).toBe("permission_denied");
    expect((await fail(review(desk.auth, staffId, first, "approve"))).code).toBe(
      "permission_denied",
    );
    expect(
      (
        await fail(
          tenancy.setStaffPhoto({ idempotencyKey: idem(), staffId, fileId: null }, as(desk.auth)),
        )
      ).code,
    ).toBe("permission_denied");
  });

  it("links: guardians and athletes' logins have none; at most 200 ids, junk dropped", async () => {
    const athlete = newPublicId("user");
    expect(await links(guardianA, [guardianA.userID, athlete, "nonsense", "ath_x"])).toEqual([]);
    const filler = Array.from({ length: 250 }, () => newPublicId("user"));
    const early = [...filler.slice(0, 10), desk.userId, ...filler.slice(10)];
    expect(await links(guardianA, early)).toHaveLength(1);
    const late = [...filler.slice(0, MAX_LINK_USER_IDS), desk.userId];
    expect(await links(guardianA, late)).toEqual([]);
    expect(await links(guardianA, [desk.userId, desk.userId], "1024")).toHaveLength(1);
  });

  it("adminStaff carries the photo state, never a file id", async () => {
    const { staff } = await tenancy.adminStaff(as(A.owner));
    const row = staff.find((s) => s.staff.id === staffId)!;
    expect(row.officialPhoto).toEqual({ status: "approved", hasApproved: true });
    expect(row.staff.photoFileId).toBeNull();
    expect(JSON.stringify(row)).not.toMatch(/fil_/);
  });

  it("the queue lists waiting photos first and counts what is needed", async () => {
    const q = await queue(admin.auth, "all");
    expect(q.mode).toBe("warn");
    expect(q.counts.staff).toBe(q.counts.approved + q.counts.needed);
    const pendingFirst = q.rows.findIndex((r) => r.status !== "pending");
    expect(q.rows.slice(pendingFirst).every((r) => r.status !== "pending")).toBe(true);
    const needed = await queue(admin.auth);
    expect(needed.rows.every((r) => !r.hasApproved)).toBe(true);
    expect(needed.rows.map((r) => r.staffId)).not.toContain(staffId);
    expect((await fail(queue(admin.auth, "bogus" as never))).code).toBe("invalid_argument");
  });

  it("a reviewer removes a photo; adds one on a staff member's behalf (approved at once)", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const set = (fileId: string | null, who = admin.auth) =>
      tenancy.setStaffPhoto({ idempotencyKey: idem(), staffId, fileId }, as(who));
    expect(await set(null)).toEqual({ staffId, photoFileId: null });
    expect(await links(guardianA, [desk.userId])).toEqual([]);
    expect(await fileExists(admin.auth, first)).toBe(false);
    expect(audits.mock.calls.map(([m]) => m.action)).toContain("staff_photo.removed");

    // On their behalf: the reviewer's own upload, approved at once.
    const theirs = await upload(admin.auth);
    expect(await set(theirs)).toEqual({ staffId, photoFileId: null });
    expect(await links(guardianA, [desk.userId])).toHaveLength(1);
    expect((await tenancy.myStaffPhoto(as(desk.auth))).status).toBe("approved");
    const added = audits.mock.calls.find(
      ([m]) => m.action === "staff_photo.approved" && m.target.id === staffId,
    )![0];
    expect(added.changes).toContainEqual(
      expect.objectContaining({ field: "addedByReviewer", after: true }),
    );
    expect(JSON.stringify(added)).not.toMatch(/fil_/);

    // Someone else's upload, a wrong purpose or an unready photo are refused.
    expect(await fail(set(await upload(desk.auth)))).toMatchObject({ code: "not_found" });
    expect(await fail(set(await upload(admin.auth, { purpose: "profile_photo" })))).toMatchObject({
      stable: "tenancy_choose_photo_uploaded_as_staff_photo",
    });
    expect(await fail(set(await upload(admin.auth, { state: "scanning" })))).toMatchObject({
      code: "failed_precondition",
      stable: "tenancy_staff_photo_still_checking",
    });
    expect(await links(guardianA, [desk.userId])).toHaveLength(1);
  });
});

describe("the self-approval rule", () => {
  it("allowed (and audited) for the only reviewer; refused once a second one exists", async () => {
    const S = await academy("sphs");
    const solo = await member(S, "admin", "Sami Solo");
    const audits = vi.spyOn(auditRecorded, "publish");
    const own = await upload(solo.auth);
    const staffId = (await submit(solo.auth, own)).staffId!;
    await review(solo.auth, staffId, own, "approve");
    const approve = audits.mock.calls.find(([m]) => m.action === "staff_photo.approved")![0];
    expect(approve.changes).toContainEqual(
      expect.objectContaining({ field: "selfApproved", after: true }),
    );

    const second = await member(S, "admin", "Sara Second");
    const next = await upload(solo.auth);
    await submit(solo.auth, next);
    expect(await fail(review(solo.auth, staffId, next, "approve"))).toMatchObject({
      code: "permission_denied",
      stable: "tenancy_staff_photo_not_own_review",
    });
    // Adding one's own photo through the reviewer route follows the same rule.
    expect(
      await fail(
        tenancy.setStaffPhoto(
          { idempotencyKey: idem(), staffId, fileId: await upload(solo.auth) },
          as(solo.auth),
        ),
      ),
    ).toMatchObject({ stable: "tenancy_staff_photo_not_own_review" });
    await review(second.auth, staffId, next, "approve");
    expect(await links(solo.auth, [solo.userId])).toHaveLength(1);
  });
});

describe("leavers, the purge and account erasure", () => {
  it("revoked: hidden at once; given back: restored; purged on day 30, not day 29", async () => {
    const L = await member(A, "front_desk", "Lina Leaver");
    const f = await upload(L.auth);
    const staffId = (await submit(L.auth, f)).staffId!;
    await review(admin.auth, staffId, f, "approve");
    expect(await links(guardianA, [L.userId])).toHaveLength(1);

    await iam.revokeGrant({ id: L.grantId }, as(A.owner));
    // `encore test` also delivers the event to the real subscription, which may handle it first:
    // the outcome is checked, not which of the two calls made the change.
    await onStaffPhotoGrantChanged(grantMsg(A, "revoked", L.userId, "front_desk"));
    expect(await leftAt(A, staffId)).not.toBeNull();
    expect(await links(guardianA, [L.userId])).toEqual([]);
    const q = await queue(admin.auth, "all");
    expect(q.rows.map((r) => r.staffId)).not.toContain(staffId);

    // Given again (day 10): back, with no new approval.
    const again = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: L.userId,
        role: "front_desk",
        scopeId: A.rootScopeId,
      },
      as(A.owner),
    );
    await onStaffPhotoGrantChanged(grantMsg(A, "given", L.userId, "front_desk"));
    expect(await leftAt(A, staffId)).toBeNull();
    expect(await links(guardianA, [L.userId])).toHaveLength(1);

    await iam.revokeGrant({ id: again.id }, as(A.owner));
    await onStaffPhotoGrantChanged(grantMsg(A, "revoked", L.userId, "front_desk"));
    const audits = vi.spyOn(auditRecorded, "publish");
    await sweepStaffPhotoPurge(new Date(Date.now() + 29 * DAY), { tenantIds: [A.tenantId] });
    expect(await rowCount(A, L.userId)).toBe(1);
    expect(await fileExists(admin.auth, f)).toBe(true);
    await sweepStaffPhotoPurge(new Date(Date.now() + 30 * DAY + 60_000), {
      tenantIds: [A.tenantId],
    });
    expect(await rowCount(A, L.userId)).toBe(0);
    expect(await fileExists(admin.auth, f)).toBe(false);
    const removed = audits.mock.calls.find(
      ([m]) => m.action === "staff_photo.removed" && m.target.id === staffId,
    )![0];
    expect(removed.actor).toMatchObject({ role: "system", userId: null });
    expect(JSON.stringify(removed)).not.toMatch(/fil_/);
  });

  it("a revoked grant that leaves another staff role changes nothing", async () => {
    const M = await member(A, "front_desk", "Maya Multi");
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: M.userId, role: "finance", scopeId: A.rootScopeId },
      as(A.owner),
    );
    const f = await upload(M.auth);
    const staffId = (await submit(M.auth, f)).staffId!;
    await review(admin.auth, staffId, f, "approve");
    await iam.revokeGrant({ id: M.grantId }, as(A.owner));
    expect(await onStaffPhotoGrantChanged(grantMsg(A, "revoked", M.userId, "front_desk"))).toEqual({
      left: 0,
      back: 0,
    });
    expect(await links(guardianA, [M.userId])).toHaveLength(1);
  });

  it("account erasure removes the person's photos in every academy", async () => {
    const B = await academy("sphe");
    const userId = newPublicId("user");
    const inA = await member(A, "front_desk", "Erin Erased", userId);
    const inB = await member(B, "front_desk", "Erin Erased", userId);
    const fa = await upload(inA.auth);
    const fb = await upload(inB.auth);
    const sa = (await submit(inA.auth, fa)).staffId!;
    await submit(inB.auth, fb);
    await review(admin.auth, sa, fa, "approve");
    expect(await onStaffPhotoAccountErased({ version: 1, userId })).toEqual({ removed: 2 });
    expect(await rowCount(A, userId)).toBe(0);
    expect(await rowCount(B, userId)).toBe(0);
    expect(await links(guardianA, [userId])).toEqual([]);
    expect(await fileExists(inA.auth, fa)).toBe(false);
    expect(await fileExists(inB.auth, fb)).toBe(false);
  });
});

describe("block mode through safety's vetting gate", () => {
  it("warn lets a coach without a photo on a team; block refuses until it is approved", async () => {
    const C = await academy("sphb");
    const own = { authData: C.owner };
    const s = await tenancy.adminStructure(own);
    const branch = await tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        organizationScopeId: s.organizations[0]!.organization.scopeId,
        regionId: s.regions[0]!.id,
        name: "Downtown",
        address: "Al Wasl Rd",
        city: "Dubai",
        sports: ["football"],
        capacity: 120,
        facilities: [],
      },
      own,
    );
    const season = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      own,
    );
    const coachUser = newPublicId("user");
    const { staffId } = await tenancy.saveStaff(
      { userId: coachUser, name: "Omar Coach", title: "Coach", email: "omar@example.test" },
      own,
    );
    await clearStaff([staffId], own);
    const team = (name: string) => ({
      idempotencyKey: idem(),
      branchScopeId: branch.scopeId,
      seasonId: season.id,
      name,
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 18,
      coaches: [{ staffId, role: "head_coach" as const }],
    });
    expect((await tenancy.upsertTeam(team("U10 Warn"), own)).id).toMatch(/^tea_/);

    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "staff.officialPhoto.missing",
        value: "block",
      },
      own,
    );
    const refused = await fail(tenancy.upsertTeam(team("U10 Block"), own));
    expect(refused).toMatchObject({ code: "failed_precondition", stable: "staff_not_cleared" });
    expect(refused.message).toContain("official photo");

    const coach = (await member(C, "coach", "Omar Coach", coachUser)).auth;
    const f = await upload(coach);
    await submit(coach, f);
    await review(C.owner, staffId, f, "approve");
    expect((await tenancy.upsertTeam(team("U10 Block"), own)).id).toMatch(/^tea_/);
    expect((await queue(C.owner, "all")).mode).toBe("block");
  });
});

/*
 * Review 2026-11-14 (CODEX-REVIEW-2): one test per finding. Races line two requests up with a
 * barrier at a named point (`_staffPhotoRace`), never with sleeps.
 */

/** A promise and the function that settles it. */
function latch() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}

/** Holds the first request reaching `point` in `tenantId` until `release.open()`. */
function holdAt(point: StaffPhotoRacePoint, tenantId: string) {
  const reached = latch();
  const release = latch();
  let held = false;
  _staffPhotoRace.at = async (p, t) => {
    if (p !== point || t !== tenantId || held) return;
    held = true;
    reached.open();
    await release.opened;
  };
  return { reached: reached.opened, release: release.open };
}

const setPhoto = (who: AuthData, staffId: string, fileId: string | null, key = idem()) =>
  tenancy.setStaffPhoto({ idempotencyKey: key, staffId, fileId }, as(who));

/** AuthData as the auth handler builds it: iam's resolved grants (custom roles expanded). */
async function resolvedAuth(t: Academy, userId: string, name: string): Promise<AuthData> {
  const { grants } = await iam.resolve({ userID: userId, tenantID: t.tenantId });
  return authAs({ tenantID: t.tenantId, userID: userId, grants, name });
}

/** A staff member with an approved photo; returns their staff id and the file. */
async function approvedStaff(t: Academy, reviewer: AuthData, role: string, name: string) {
  const m = await member(t, role, name);
  const f = await upload(m.auth);
  const staffId = (await submit(m.auth, f)).staffId!;
  await review(reviewer, staffId, f, "approve");
  return { ...m, staffId, file: f };
}

const leftAt = async (t: Academy, staffId: string) =>
  withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
    const [r] = await em.execute<{ left_at: Date | null }[]>(
      `SELECT left_at FROM staff_official_photos WHERE staff_id = ?::uuid`,
      [fromPublicId("staff", staffId)],
    );
    return r?.left_at ?? null;
  });

/** The object a signed link points at (its path), whatever the signature. */
const objectOf = (url: string) => new URL(url).pathname;

describe("review H1: every holder of staff.photos.review counts for the self-approval rule", () => {
  it("a custom-role or a direct-permission reviewer stops an admin approving their own photo", async () => {
    const S = await academy("sph1");
    const solo = await member(S, "admin", "Sami Solo");
    const own = await upload(solo.auth);
    const staffId = (await submit(solo.auth, own)).staffId!;
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Photo reviewers", groups: { staff: "full" } },
      as(S.owner),
    );
    const custom = await member(S, `custom:${role.id}`, "Cara Custom");
    const refused = { code: "permission_denied", stable: "tenancy_staff_photo_not_own_review" };
    expect(await fail(review(solo.auth, staffId, own, "approve"))).toMatchObject(refused);
    expect(await fail(setPhoto(solo.auth, staffId, await upload(solo.auth)))).toMatchObject(
      refused,
    );
    await iam.revokeGrant({ id: custom.grantId }, as(S.owner));

    const direct = newPublicId("user");
    await identity.addMembership({
      userId: direct,
      tenantId: S.tenantId,
      personas: [],
      requireVerified: false,
    });
    const g = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: direct,
        permission: "staff.photos.review",
        scopeId: S.rootScopeId,
      },
      as(S.owner),
    );
    expect(await fail(review(solo.auth, staffId, own, "approve"))).toMatchObject(refused);
    expect(await fail(setPhoto(solo.auth, staffId, await upload(solo.auth)))).toMatchObject(
      refused,
    );

    // Alone again: the exception applies.
    await iam.revokeGrant({ id: g.id }, as(S.owner));
    expect((await review(solo.auth, staffId, own, "approve")).status).toBe("approved");
  });
});

describe("review H2: a reviewer adds a photo only for someone who holds a staff role now", () => {
  it("refuses a leaver (left_at stays) and a directory record whose login is guardian-only", async () => {
    const L = await approvedStaff(A, admin.auth, "front_desk", "Lena Left");
    await iam.revokeGrant({ id: L.grantId }, as(A.owner));
    await onStaffPhotoGrantChanged(grantMsg(A, "revoked", L.userId, "front_desk"));
    const notStaff = { code: "failed_precondition", stable: "tenancy_staff_photo_not_staff" };
    expect(await fail(setPhoto(admin.auth, L.staffId, await upload(admin.auth)))).toMatchObject(
      notStaff,
    );
    expect(await leftAt(A, L.staffId)).not.toBeNull();
    expect(await links(guardianA, [L.userId])).toEqual([]);

    const g = newPublicId("user");
    await identity.addMembership({
      userId: g,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: g,
        role: "guardian",
        conditions: ["own-children"],
        scopeId: A.rootScopeId,
      },
      as(A.owner),
    );
    const { staffId } = await tenancy.saveStaff(
      { userId: g, name: "Gus Guardian", title: "Coach", email: null },
      as(A.owner),
    );
    expect(await fail(setPhoto(admin.auth, staffId, await upload(admin.auth)))).toMatchObject(
      notStaff,
    );
    expect(await links(guardianA, [g])).toEqual([]);
  });
});

describe("review H3 / M6: idempotency replays", () => {
  it("another member replaying someone's key never gets their waiting photo", async () => {
    const P = await member(A, "front_desk", "Pia Private");
    const other = await member(A, "coach", "Otto Other");
    const key = idem();
    const f = await upload(P.auth);
    const mine = await tenancy.submitMyStaffPhoto({ idempotencyKey: key, fileId: f }, as(P.auth));
    expect(mine.pending?.url).toBeTruthy();
    for (const who of [other.auth, guardianA]) {
      const replay = await tenancy.submitMyStaffPhoto(
        { idempotencyKey: key, fileId: null },
        as(who),
      );
      expect(replay.staffId).not.toBe(mine.staffId);
      expect(replay.pending).toBeNull();
      expect(replay.approved).toBeNull();
    }
    // With a file, the role check runs before anything stored is looked at.
    expect(
      await fail(tenancy.submitMyStaffPhoto({ idempotencyKey: key, fileId: f }, as(guardianA))),
    ).toMatchObject({ code: "permission_denied" });
    // The waiting photo is untouched.
    expect((await tenancy.myStaffPhoto(as(P.auth))).pending?.url).toBeTruthy();
  });

  it("a retried submit or review answers today's state with fresh links, not the stored answer", async () => {
    const R = await member(A, "front_desk", "Rita Retry");
    const key = idem();
    const f = await upload(R.auth);
    const first = await tenancy.submitMyStaffPhoto({ idempotencyKey: key, fileId: f }, as(R.auth));
    expect(first.status).toBe("pending");
    const reviewKey = idem();
    const approved = await tenancy.reviewStaffPhoto(
      { idempotencyKey: reviewKey, staffId: first.staffId!, pendingFileId: f, decision: "approve" },
      as(admin.auth),
    );
    expect(approved.status).toBe("approved");
    const again = await tenancy.submitMyStaffPhoto({ idempotencyKey: key, fileId: f }, as(R.auth));
    expect(again).toMatchObject({ status: "approved", pending: null });
    expect(again.approved?.url).toBeTruthy();
    // The photo is removed; the reviewer's retried approval shows that, and changes nothing.
    await setPhoto(admin.auth, first.staffId!, null);
    const retried = await tenancy.reviewStaffPhoto(
      { idempotencyKey: reviewKey, staffId: first.staffId!, pendingFileId: f, decision: "approve" },
      as(admin.auth),
    );
    expect(retried).toMatchObject({ status: "missing", hasApproved: false, approvedUrl: null });
  });
});

describe("review H4: a deletion that did not happen is retried, never reported done", () => {
  it("purge: the files service fails, the row stays hidden and the next sweep finishes it", async () => {
    const P = await academy("sph4");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Leo Leaver");
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const later = new Date(Date.now() + 31 * DAY);
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValue(new Error("files unavailable"));
    const out = await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] });
    expect(out.removed).toBe(0);
    expect(await rowCount(P, L.userId)).toBe(1);
    expect(await fileExists(rev.auth, L.file)).toBe(true);
    expect(await links(rev.auth, [L.userId])).toEqual([]);

    vi.restoreAllMocks();
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).removed).toBe(1);
    expect(await rowCount(P, L.userId)).toBe(0);
    expect(await fileExists(rev.auth, L.file)).toBe(false);
  });

  it("erasure: the handler fails (redelivered), the photo stops showing, the sweep finishes it", async () => {
    const E = await academy("sph4e");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Xena Erased");
    // A reviewer-uploaded photo of the same person goes too.
    const byReviewer = await upload(rev.auth);
    await setPhoto(rev.auth, X.staffId, byReviewer);
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValue(new Error("files unavailable"));
    await expect(onStaffPhotoAccountErased({ version: 1, userId: X.userId })).rejects.toThrow();
    expect(await rowCount(E, X.userId)).toBe(1);
    expect(await links(rev.auth, [X.userId])).toEqual([]);
    expect(await fileExists(rev.auth, byReviewer)).toBe(true);

    vi.restoreAllMocks();
    await sweepStaffPhotoPurge(new Date(), { tenantIds: [E.tenantId] });
    expect(await rowCount(E, X.userId)).toBe(0);
    expect(await fileExists(rev.auth, byReviewer)).toBe(false);
  });
});

describe("review M1: being staff is iam's answer (custom roles count, dates apply)", () => {
  it("a custom-role-only staff member adds a photo; revoking a built-in role keeps them", async () => {
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: `Kit managers ${idem()}`, groups: { users_access: "read" } },
      as(A.owner),
    );
    const K = await member(A, `custom:${role.id}`, "Kit Keeper");
    const real = await resolvedAuth(A, K.userId, "Kit Keeper");
    expect((await tenancy.myStaffPhoto(as(real))).eligible).toBe(true);
    const f = await upload(real);
    const mine = await submit(real, f);
    expect(mine.status).toBe("pending");
    await review(admin.auth, mine.staffId!, f, "approve");

    // A built-in role given and revoked again: the custom role is still a staff role.
    const extra = await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: K.userId, role: "coach", scopeId: A.rootScopeId },
      as(A.owner),
    );
    await iam.revokeGrant({ id: extra.id }, as(A.owner));
    expect(await onStaffPhotoGrantChanged(grantMsg(A, "revoked", K.userId, "coach"))).toEqual({
      left: 0,
      back: 0,
    });
    expect(await links(guardianA, [K.userId])).toHaveLength(1);
  });

  it("an expired staff grant is not staff: no new photo, and the sweep sees them leave", async () => {
    const X = await approvedStaff(A, admin.auth, "front_desk", "Xavi Expired");
    await withTenant(await iamOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE grants SET starts_at = now() - interval '2 days', expires_at = now() - interval '1 day'
          WHERE id = ?::uuid`,
        [fromPublicId("grant", X.grantId)],
      ),
    );
    const real = await resolvedAuth(A, X.userId, "Xavi Expired");
    expect((await tenancy.myStaffPhoto(as(real))).eligible).toBe(false);
    expect(await fail(submit(real, await upload(real)))).toMatchObject({
      code: "permission_denied",
      stable: "tenancy_no_staff_role_in_this_academy",
    });
    await sweepStaffPhotoPurge(new Date(), { tenantIds: [A.tenantId] });
    expect(await links(guardianA, [X.userId])).toEqual([]);
    expect(await leftAt(A, X.staffId)).not.toBeNull();
  });
});

describe("review M2 / M4 / M5: races, each lined up with a barrier", () => {
  it("M2: two submits of the same file at once keep that file waiting", async () => {
    const D = await member(A, "front_desk", "Dora Double");
    const staffId = (await submit(D.auth, await upload(D.auth))).staffId!;
    const f = await upload(D.auth);
    let arrived = 0;
    const both = latch();
    _staffPhotoRace.at = async (p, t) => {
      if (p !== "submit:before-lock" || t !== A.tenantId) return;
      if (++arrived === 2) both.open();
      await both.opened;
    };
    await Promise.all([submit(D.auth, f), submit(D.auth, f)]);
    expect(arrived).toBe(2);
    expect(await fileExists(D.auth, f)).toBe(true);
    const mine = await tenancy.myStaffPhoto(as(D.auth));
    expect(mine).toMatchObject({ staffId, status: "pending" });
    expect(mine.pending?.url).toBeTruthy();
    const row = (await queue(admin.auth, "pending")).rows.find((r) => r.staffId === staffId)!;
    expect(row.pendingFileId).toBe(f);
  });

  it("M4: removing a photo never deletes a replacement added meanwhile", async () => {
    const M = await approvedStaff(A, admin.auth, "front_desk", "Mona Meanwhile");
    const hold = holdAt("remove:after-commit", A.tenantId);
    const removing = setPhoto(admin.auth, M.staffId, null);
    await hold.reached;
    const g = await upload(admin.auth);
    await setPhoto(admin.auth, M.staffId, g);
    hold.release();
    await removing;
    expect(await fileExists(admin.auth, M.file)).toBe(false);
    expect(await fileExists(admin.auth, g)).toBe(true);
    expect(await links(guardianA, [M.userId])).toHaveLength(1);
  });

  it("M5: a staff member who returns while the purge runs keeps their photo", async () => {
    const P = await academy("sph5");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const R = await approvedStaff(P, rev.auth, "front_desk", "Ruth Returns");
    await iam.revokeGrant({ id: R.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", R.userId, "front_desk"));
    const hold = holdAt("purge:before-claim", P.tenantId);
    const sweeping = sweepStaffPhotoPurge(new Date(Date.now() + 31 * DAY), {
      tenantIds: [P.tenantId],
    });
    await hold.reached;
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: R.userId,
        role: "front_desk",
        scopeId: P.rootScopeId,
      },
      as(P.owner),
    );
    await onStaffPhotoGrantChanged(grantMsg(P, "given", R.userId, "front_desk"));
    expect(await leftAt(P, R.staffId)).toBeNull();
    hold.release();
    await sweeping;
    expect(await rowCount(P, R.userId)).toBe(1);
    expect(await fileExists(rev.auth, R.file)).toBe(true);
    expect(await links(rev.auth, [R.userId])).toHaveLength(1);
  });
});

describe("review M3: a staff photo file belongs to one staff record", () => {
  it("a reviewer's upload added for one person can't be reused for another", async () => {
    const one = await member(A, "coach", "Sam One");
    const two = await member(A, "coach", "Sue Two");
    const s1 = (await submit(one.auth, await upload(one.auth))).staffId!;
    const s2 = (await submit(two.auth, await upload(two.auth))).staffId!;
    const g = await upload(admin.auth);
    await setPhoto(admin.auth, s1, g);
    expect(await fail(setPhoto(admin.auth, s2, g))).toMatchObject({
      code: "invalid_argument",
      stable: "tenancy_staff_photo_used_elsewhere",
    });
    expect(await links(guardianA, [one.userId])).toHaveLength(1);
    expect(await links(guardianA, [two.userId])).toEqual([]);
  });
});

describe("review L1: the queue past the files service's 300 links per call", () => {
  it("301 waiting photos all come with a picture; no signing call asks for more than 300", async () => {
    const Q = await academy("sphl");
    const rev = await member(Q, "admin", "Rhea Reviewer");
    await withTenant(await getOrm(), { tenantID: Q.tenantId }, async (em) => {
      for (let i = 0; i < 301; i++) {
        const staffId = newPublicId("staff");
        const userId = newPublicId("user");
        const profile = {
          staffId,
          userId,
          name: `Staff ${String(i).padStart(3, "0")}`,
          title: "Coach",
          email: null,
          office: false,
          status: "active",
        };
        await em.execute(
          `INSERT INTO structure_staff (tenant_id, staff_id, profile, revision, updated_at)
           VALUES (?::uuid, ?::uuid, ?::jsonb, 1, now())`,
          [
            fromPublicId("tenant", Q.tenantId),
            fromPublicId("staff", staffId),
            JSON.stringify(profile),
          ],
        );
        await em.execute(
          `INSERT INTO staff_official_photos (tenant_id, staff_id, user_id, pending_file_id, submitted_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, gen_random_uuid(), now())`,
          [
            fromPublicId("tenant", Q.tenantId),
            fromPublicId("staff", staffId),
            fromPublicId("user", userId),
          ],
        );
      }
    });
    // The files service's own rule: at most 300 items per call, the rest left out.
    const signing = vi.spyOn(files, "ownedFileUrls").mockImplementation(async (req) => ({
      urls: req.items.slice(0, 300).map((i) => ({
        fileId: i.fileId,
        url: `https://signed.test/${i.fileId}`,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      })),
    }));
    const q = await queue(rev.auth, "pending");
    expect(q.rows).toHaveLength(301);
    expect(q.rows.filter((r) => !r.pendingUrl)).toEqual([]);
    for (const [req] of signing.mock.calls) expect(req.items.length).toBeLessThanOrEqual(300);
  });
});

describe("review notes: lifecycle invalidation, the original file, the drawn avatar", () => {
  it("a grant change that makes someone a leaver publishes the staff record-changed event", async () => {
    const N = await approvedStaff(A, admin.auth, "front_desk", "Nina Notice");
    const published = vi.spyOn(recordChanged, "publish");
    await iam.revokeGrant({ id: N.grantId }, as(A.owner));
    await onStaffPhotoGrantChanged(grantMsg(A, "revoked", N.userId, "front_desk"));
    expect(published.mock.calls.map(([m]) => m)).toContainEqual(
      expect.objectContaining({ tenantId: A.tenantId, resource: "staff", id: N.staffId }),
    );
  });

  it("after a new photo is submitted, others still get the ORIGINAL approved file", async () => {
    const O = await approvedStaff(A, admin.auth, "front_desk", "Owen Original");
    const original = await files.ownedFileUrls(
      {
        items: [{ fileId: O.file, ownerId: O.staffId }],
        purpose: "staff_official_photo",
        variant: "256",
      },
      as(admin.auth),
    );
    const g = await upload(O.auth);
    await submit(O.auth, g);
    const shown = await links(guardianA, [O.userId]);
    expect(shown).toHaveLength(1);
    expect(objectOf(shown[0]!.url)).toBe(objectOf(original.urls[0]!.url));
    const waiting = await files.ownedFileUrls(
      {
        items: [{ fileId: g, ownerId: O.staffId }],
        purpose: "staff_official_photo",
        variant: "256",
      },
      as(admin.auth),
    );
    expect(objectOf(shown[0]!.url)).not.toBe(objectOf(waiting.urls[0]!.url));
  });

  it("queue rows carry the person's drawn avatar (null = their default)", async () => {
    const V = await member(A, "coach", "Vera Avatar");
    const staffId = (await submit(V.auth, await upload(V.auth))).staffId!;
    const avatar = {
      style: "flat",
      head: "round",
      skin: "s3",
      hair: "h2",
      expression: "smile",
      background: "b1",
      extras: [],
    };
    vi.spyOn(identity, "memberAvatars").mockImplementation(async ({ userIds }) => ({
      avatars: userIds.filter((u) => u === V.userId).map((userId) => ({ userId, avatar })),
    }));
    const rows = (await queue(admin.auth, "all")).rows;
    expect(rows.find((r) => r.staffId === staffId)?.avatar).toEqual(avatar);
    expect(rows.find((r) => r.userId === desk.userId)?.avatar).toBeNull();
  });
});

/* Re-review 2026-11-14 (CODEX-REVIEW-5): N2, N3, N4. */
describe("re-review N2: files attached but never recorded still go", () => {
  it("account erasure deletes a photo left attached by a refused 'still checking' add", async () => {
    const E = await academy("sphn2e");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Nadia Leftover");
    const stray = await upload(rev.auth, { state: "scanning" });
    expect(await fail(setPhoto(rev.auth, X.staffId, stray))).toMatchObject({
      stable: "tenancy_staff_photo_still_checking",
    });
    expect(await fileExists(rev.auth, stray)).toBe(true);
    expect(await onStaffPhotoAccountErased({ version: 1, userId: X.userId })).toEqual({
      removed: 1,
    });
    expect(await fileExists(rev.auth, stray)).toBe(false);
    expect(await fileExists(rev.auth, X.file)).toBe(false);
  });

  it("the 30-day purge deletes a leaver's stray attached file too", async () => {
    const P = await academy("sphn2p");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Lars Leftover");
    const stray = await upload(rev.auth, { state: "scanning" });
    await fail(setPhoto(rev.auth, L.staffId, stray));
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const later = new Date(Date.now() + 31 * DAY);
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).removed).toBe(1);
    expect(await fileExists(rev.auth, stray)).toBe(false);
    expect(await fileExists(rev.auth, L.file)).toBe(false);
  });
});

describe("re-review N3: a file sent again after its deletion failed survives the cleanup", () => {
  it("own submit and reviewer add both keep the re-sent file", async () => {
    const P = await member(A, "front_desk", "Rhys Resend");
    const f = await upload(P.auth);
    const staffId = (await submit(P.auth, f)).staffId!;
    // Withdrawn; the files service is down, so f waits in the cleanup list.
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValueOnce(new Error("files unavailable"));
    await submit(P.auth, null);
    vi.restoreAllMocks();
    expect(await fileExists(P.auth, f)).toBe(true);
    const again = await submit(P.auth, f);
    expect(await fileExists(P.auth, f)).toBe(true);
    expect(again.pending?.url).toBeTruthy();

    const g = await upload(admin.auth);
    await setPhoto(admin.auth, staffId, g);
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValueOnce(new Error("files unavailable"));
    await setPhoto(admin.auth, staffId, null);
    vi.restoreAllMocks();
    expect(await fileExists(admin.auth, g)).toBe(true);
    await setPhoto(admin.auth, staffId, g);
    expect(await fileExists(admin.auth, g)).toBe(true);
    expect(await links(guardianA, [P.userId])).toHaveLength(1);
    // A later cleanup (the sweep) still leaves it alone.
    await sweepStaffPhotoPurge(new Date(), { tenantIds: [A.tenantId] });
    expect(await fileExists(admin.auth, g)).toBe(true);
  });
});

describe("re-review N4: links write nothing, so a read-only academy still gets them", () => {
  it("answers for a read-only academy", async () => {
    const R = await approvedStaff(A, admin.auth, "front_desk", "Rosa Readonly");
    const ro: AuthData = { ...guardianA, tenantReadOnly: true };
    const shown = await tenancy.staffPhotoLinks({ userIds: [R.userId] }, as(ro));
    expect(shown.links).toHaveLength(1);
    expect(shown.links[0]).toMatchObject({ userId: R.userId, staffId: R.staffId });
  });
});

/* Final check 2026-11-14 (CODEX-REVIEW-5 "Final check"): (a), (b), (c). */
describe("final check (a): a refused first add is reached by erasure", () => {
  it("erasing someone whose first reviewer add was refused ('still checking') deletes that file", async () => {
    const E = await academy("sphfa");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await member(E, "front_desk", "Faye First");
    const { staffId } = await tenancy.saveStaff(
      { userId: X.userId, name: "Faye First", title: "Coach", email: null },
      as(E.owner),
    );
    expect(await rowCount(E, X.userId)).toBe(0);
    const stray = await upload(rev.auth, { state: "scanning" });
    expect(await fail(setPhoto(rev.auth, staffId, stray))).toMatchObject({
      stable: "tenancy_staff_photo_still_checking",
    });
    expect(await fileExists(rev.auth, stray)).toBe(true);
    await onStaffPhotoAccountErased({ version: 1, userId: X.userId });
    expect(await fileExists(rev.auth, stray)).toBe(false);
    expect(await rowCount(E, X.userId)).toBe(0);
  });
});

describe("final check (b): a row past its purge date is the purge's", () => {
  const changed = { code: "failed_precondition", stable: "tenancy_staff_photo_changed" };

  /** Make `staffId`'s row 31 days past leaving by the database's clock, and its academy due. */
  async function pastDue(t: Academy, staffId: string) {
    await withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
      await em.execute(
        `UPDATE staff_official_photos SET left_at = now() - interval '31 days' WHERE staff_id = ?::uuid`,
        [fromPublicId("staff", staffId)],
      );
      await em.execute(
        `INSERT INTO staff_photo_purge_schedule (tenant_id, due_on) VALUES (?::uuid, current_date)
         ON CONFLICT (tenant_id) DO UPDATE SET due_on = EXCLUDED.due_on`,
        [fromPublicId("tenant", t.tenantId)],
      );
    });
  }

  it("a member back after 30 days adds a photo at once: the old row is purged first", async () => {
    const P = await academy("sphfb");
    const rev = await member(P, "admin", "Rhea Reviewer");
    // Staff again (their grant stands) but left 31 days ago, the sweep not run yet.
    const R = await approvedStaff(P, rev.auth, "front_desk", "Dev Due");
    await pastDue(P, R.staffId);
    expect(await links(rev.auth, [R.userId])).toEqual([]);
    const audits = vi.spyOn(auditRecorded, "publish");
    const mine = await submit(R.auth, await upload(R.auth));
    expect(mine).toMatchObject({ status: "pending", approved: null, rejection: null });
    expect(await fileExists(rev.auth, R.file)).toBe(false);
    expect(await rowCount(P, R.userId)).toBe(1);
    expect(
      audits.mock.calls.some(
        ([m]) => m.action === "staff_photo.removed" && m.target.id === R.staffId,
      ),
    ).toBe(true);

    // The reviewer route too: added for someone back after 30 days, approved at once.
    const Q = await approvedStaff(P, rev.auth, "coach", "Quinn Back");
    await pastDue(P, Q.staffId);
    const g = await upload(rev.auth);
    await setPhoto(rev.auth, Q.staffId, g);
    expect(await fileExists(rev.auth, Q.file)).toBe(false);
    expect(await links(rev.auth, [Q.userId])).toHaveLength(1);
  });

  it("when the old files can't be deleted yet, the add says so (tenancy_staff_photo_clearing)", async () => {
    const P = await academy("sphfc");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const R = await approvedStaff(P, rev.auth, "front_desk", "Cleo Clearing");
    await pastDue(P, R.staffId);
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValue(new Error("files unavailable"));
    const clearing = { code: "failed_precondition", stable: "tenancy_staff_photo_clearing" };
    expect(await fail(submit(R.auth, await upload(R.auth)))).toMatchObject(clearing);
    expect(await fail(setPhoto(rev.auth, R.staffId, await upload(rev.auth)))).toMatchObject(
      clearing,
    );
    expect(await links(rev.auth, [R.userId])).toEqual([]);
    vi.restoreAllMocks();
    expect((await submit(R.auth, await upload(R.auth))).status).toBe("pending");
    expect(await fileExists(rev.auth, R.file)).toBe(false);
  });

  it("a submit racing the purge's delete-all is refused, never left on a deleted file", async () => {
    const P = await academy("sphfr");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const R = await approvedStaff(P, rev.auth, "front_desk", "Rex Race");
    await iam.revokeGrant({ id: R.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", R.userId, "front_desk"));
    const purgeAt = latch();
    const purgeGo = latch();
    const submitAt = latch();
    _staffPhotoRace.at = async (p, t) => {
      if (t !== P.tenantId) return;
      if (p === "purge:before-remove-all") {
        purgeAt.open();
        await purgeGo.opened;
      }
      if (p === "submit:before-lock") submitAt.open();
    };
    const sweeping = sweepStaffPhotoPurge(new Date(Date.now() + 31 * DAY), {
      tenantIds: [P.tenantId],
    });
    await purgeAt.opened;
    // A staff role again while the purge is between its check and its delete-all.
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: R.userId,
        role: "front_desk",
        scopeId: P.rootScopeId,
      },
      as(P.owner),
    );
    const f = await upload(R.auth);
    const submitting = fail(submit(R.auth, f));
    await submitAt.opened;
    purgeGo.open();
    await sweeping;
    expect(await submitting).toMatchObject(changed);
    expect(await rowCount(P, R.userId)).toBe(0);
    expect(await fileExists(rev.auth, f)).toBe(false);
    _staffPhotoRace.at = undefined;
    expect((await submit(R.auth, await upload(R.auth))).status).toBe("pending");
  });
});

describe("final check (c): links are never cached", () => {
  it("answers with Cache-Control: private, no-store", async () => {
    const C = await approvedStaff(A, admin.auth, "front_desk", "Cara Cache");
    const r = await tenancy.staffPhotoLinks({ userIds: [C.userId] }, as(guardianA));
    expect(r.links).toHaveLength(1);
    expect((r as unknown as { cacheControl?: string }).cacheControl).toBe("private, no-store");
  });
});

describe("SP-8: a staff member removes their own approved photo", () => {
  const removeMine = (who: AuthData, idempotencyKey = idem()) =>
    tenancy.removeMyStaffPhoto({ idempotencyKey }, as(who));

  it("deletes the approved file at once, with no reviewer step; the audit carries ids only", async () => {
    const M = await approvedStaff(A, admin.auth, "coach", "Mona Mine");
    expect(await links(guardianA, [M.userId])).toHaveLength(1);
    const audits = vi.spyOn(auditRecorded, "publish");

    const key = idem();
    const after = await removeMine(M.auth, key);
    expect(after).toMatchObject({ status: "missing", approved: null, pending: null });
    expect(await links(guardianA, [M.userId])).toEqual([]);
    expect(await fileExists(admin.auth, M.file)).toBe(false);

    const removed = audits.mock.calls.filter(
      ([m]) => m.action === "staff_photo.removed" && m.target.id === M.staffId,
    );
    expect(removed).toHaveLength(1);
    const event = removed[0]![0];
    expect(event.changes).toContainEqual(
      expect.objectContaining({ field: "byOwner", after: true }),
    );
    expect(event.changes).toContainEqual(
      expect.objectContaining({ field: "status", before: "approved", after: "missing" }),
    );
    expect(event.target.label ?? null).toBeNull();
    // The actor is the member who removed it, named as on every audit line by actorOf in platform/service-kit/audit.ts:
    // 53fe674bbf "feat(support): consented, audited support access (spec 046) — backend + contract"
    // (the actor's name field dates from 162d5ff865 "feat(backend): Encore + MikroORM services for
    // every module"). The record itself carries ids and status words only, never the name or the file.
    expect(event.actor).toEqual({
      userId: M.userId,
      personId: null,
      name: "Mona Mine",
      role: "coach",
      onBehalfOf: null,
    });
    expect(JSON.stringify(event)).not.toMatch(/fil_/);
    expect(JSON.stringify({ ...event, actor: null })).not.toMatch(/fil_|Mona/);

    // A retry and a second removal change nothing and record nothing more.
    expect((await removeMine(M.auth, key)).status).toBe("missing");
    expect((await removeMine(M.auth)).status).toBe("missing");
    expect(
      audits.mock.calls.filter(
        ([m]) => m.action === "staff_photo.removed" && m.target.id === M.staffId,
      ),
    ).toHaveLength(1);

    // A new photo is reviewed again, as before.
    const next = await upload(M.auth);
    expect((await submit(M.auth, next)).status).toBe("pending");
    expect(await links(guardianA, [M.userId])).toEqual([]);
    await review(admin.auth, M.staffId, next, "approve");
    expect(await links(guardianA, [M.userId])).toHaveLength(1);
  });

  it("a photo still waiting stays waiting; only the approved one goes", async () => {
    const W = await approvedStaff(A, admin.auth, "front_desk", "Wael Waiting");
    const waiting = await upload(W.auth);
    await submit(W.auth, waiting);
    const after = await removeMine(W.auth);
    expect(after.approved).toBeNull();
    expect(after.status).toBe("pending");
    expect(after.pending).not.toBeNull();
    expect(await fileExists(admin.auth, W.file)).toBe(false);
    expect(await fileExists(admin.auth, waiting)).toBe(true);
    expect((await queue(admin.auth, "pending")).rows.map((r) => r.staffId)).toContain(W.staffId);
  });

  it("someone with nothing to remove (a guardian, no photo) gets their view, nothing changes", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    expect((await removeMine(guardianA)).eligible).toBe(false);
    const bare = await member(A, "coach", "Nadia Nophoto");
    expect((await removeMine(bare.auth)).status).toBe("missing");
    expect(audits.mock.calls.filter(([m]) => m.action === "staff_photo.removed")).toEqual([]);
  });

  it("never touches another staff member's photo", async () => {
    const Other = await approvedStaff(A, admin.auth, "coach", "Omar Other");
    const Me = await approvedStaff(A, admin.auth, "coach", "Maya Me");
    await removeMine(Me.auth);
    expect(await links(guardianA, [Other.userId])).toHaveLength(1);
    expect(await fileExists(admin.auth, Other.file)).toBe(true);
  });
});

describe("SP-3 (ACA-1142): no reviewer add for an erased account", () => {
  const notStaff = { code: "failed_precondition", stable: "tenancy_staff_photo_not_staff" };

  it("after the erasure, adding a photo for the person is refused and nothing is kept", async () => {
    const E = await academy("sp3e");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Ezra Erased");
    await onStaffPhotoAccountErased({ version: 1, userId: X.userId });
    expect(await rowCount(E, X.userId)).toBe(0);
    // iam still lists the grant: the erasure, not the role, refuses the add.
    const g = await upload(rev.auth);
    expect(await fail(setPhoto(rev.auth, X.staffId, g))).toMatchObject(notStaff);
    expect(await rowCount(E, X.userId)).toBe(0);
    expect(await links(rev.auth, [X.userId])).toEqual([]);
  });

  it("inside the erasure window (files not deleted yet) the add is refused; the sweep finishes", async () => {
    const E = await academy("sp3w");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Wren Window");
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValue(new Error("files unavailable"));
    await expect(onStaffPhotoAccountErased({ version: 1, userId: X.userId })).rejects.toThrow();
    vi.restoreAllMocks();
    // The row is past due and the old file still there: the add must not start a fresh row.
    expect(await fail(setPhoto(rev.auth, X.staffId, await upload(rev.auth)))).toMatchObject(
      notStaff,
    );
    expect(await links(rev.auth, [X.userId])).toEqual([]);
    await sweepStaffPhotoPurge(new Date(), { tenantIds: [E.tenantId] });
    expect(await rowCount(E, X.userId)).toBe(0);
    expect(await fileExists(rev.auth, X.file)).toBe(false);
  });

  it("a row made for an erased account after its academy was visited is purged by the sweep", async () => {
    const E = await academy("sp3r");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await member(E, "front_desk", "Rory Late");
    const { staffId } = await tenancy.saveStaff(
      { userId: X.userId, name: "Rory Late", title: "Coach", email: null },
      as(E.owner),
    );
    await onStaffPhotoAccountErased({ version: 1, userId: X.userId });
    // What an add that passed its checks just before the erasure leaves: a row, a file attached.
    const g = await upload(rev.auth);
    await files.attachFiles({ fileIds: [g], ownerId: staffId, readers: [] }, as(rev.auth));
    await withTenant(await getOrm(), { tenantID: E.tenantId }, (em) =>
      em.execute(
        `INSERT INTO staff_official_photos (tenant_id, staff_id, user_id)
         VALUES (?::uuid, ?::uuid, ?::uuid)`,
        [
          fromPublicId("tenant", E.tenantId),
          fromPublicId("staff", staffId),
          fromPublicId("user", X.userId),
        ],
      ),
    );
    await sweepStaffPhotoPurge(new Date(Date.now() + 60_000), { tenantIds: [E.tenantId] });
    expect(await rowCount(E, X.userId)).toBe(0);
    expect(await fileExists(rev.auth, g)).toBe(false);
  });
});

describe("SP-3 (ACA-1142): the purge holds no transaction while the files service works", () => {
  it("the row is not locked during the delete-all, a second purge leaves it, and it still goes", async () => {
    const P = await academy("sp3l");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Lena Lease");
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const later = new Date(Date.now() + 31 * DAY);
    const hold = holdAt("purge:before-remove-all", P.tenantId);
    const sweeping = sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] });
    await hold.reached;
    // NOWAIT: a row lock held across the files call would fail this at once.
    const free = await withTenant(await getOrm(), { tenantID: P.tenantId }, (em) =>
      em.execute<{ staff_id: string }[]>(
        `SELECT staff_id::text FROM staff_official_photos WHERE staff_id = ?::uuid FOR UPDATE NOWAIT`,
        [fromPublicId("staff", L.staffId)],
      ),
    );
    expect(free).toHaveLength(1);
    // Another sweep meanwhile finds the row leased: it leaves it (counted failed, retried later).
    const second = await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] });
    expect(second.removed).toBe(0);
    expect(await rowCount(P, L.userId)).toBe(1);
    hold.release();
    expect((await sweeping).removed).toBe(1);
    expect(await rowCount(P, L.userId)).toBe(0);
    expect(await fileExists(rev.auth, L.file)).toBe(false);
  });

  it("a failed delete-all gives the lease back, so the next sweep finishes the row", async () => {
    const P = await academy("sp3f");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Fern Failed");
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const later = new Date(Date.now() + 31 * DAY);
    // The recorded file goes (first call); the delete-all (second call) fails.
    const real = files.removeOwnedFiles;
    let calls = 0;
    vi.spyOn(files, "removeOwnedFiles").mockImplementation(async (...args) => {
      calls += 1;
      if (calls === 2) throw new Error("files unavailable");
      return real(...args);
    });
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).failed).toBe(1);
    expect(await rowCount(P, L.userId)).toBe(1);
    const [row] = await withTenant(await getOrm(), { tenantID: P.tenantId }, (em) =>
      em.execute<{ purge_lease: Date | null }[]>(
        `SELECT purge_lease FROM staff_official_photos WHERE staff_id = ?::uuid`,
        [fromPublicId("staff", L.staffId)],
      ),
    );
    expect(row?.purge_lease ?? null).toBeNull();
    vi.restoreAllMocks();
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).removed).toBe(1);
    expect(await rowCount(P, L.userId)).toBe(0);
  });
});

/* ACA-683 (freeze promotion #8): the server enforces the staff photo notice line. */
describe("the staff photo notice line gates family and athlete reads", () => {
  /** A staff member with an approved photo who has not acknowledged the notice line yet. */
  async function unacknowledged(t: Academy, reviewer: AuthData, name: string) {
    const m = await member(t, "coach", name, newPublicId("user"), false);
    const f = await upload(m.auth);
    const staffId = (await submit(m.auth, f)).staffId!;
    await review(reviewer, staffId, f, "approve");
    return m;
  }

  it("before the acknowledgement a family and an athlete get initials; staff see the photo", async () => {
    const N = await academy("sphack");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await unacknowledged(N, rev.auth, "Nour Notyet");
    const guardian = authAs({ tenantID: N.tenantId, grants: [grant("guardian", N.rootPath)] });
    const athlete = authAs({ tenantID: N.tenantId, grants: [grant("athlete", N.rootPath)] });
    expect(await links(guardian, [C.userId])).toEqual([]);
    expect(await links(athlete, [C.userId])).toEqual([]);
    // Staff views are unchanged, and the person sees their own photo.
    expect(await links(rev.auth, [C.userId])).toHaveLength(1);
    expect(await links(N.owner, [C.userId])).toHaveLength(1);
    expect(await links(C.auth, [C.userId])).toHaveLength(1);
    // An empty value ("not yet") is no acknowledgement.
    await acknowledgeNotice(C.auth, "");
    expect(await links(guardian, [C.userId])).toEqual([]);

    await acknowledgeNotice(C.auth);
    expect(await links(guardian, [C.userId])).toHaveLength(1);
    expect(await links(athlete, [C.userId])).toHaveLength(1);
  });

  it("with the academy setting off, families get the photo without the acknowledgement", async () => {
    const N = await academy("sphoff");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await unacknowledged(N, rev.auth, "Omar Off");
    const guardian = authAs({ tenantID: N.tenantId, grants: [grant("guardian", N.rootPath)] });
    expect(await links(guardian, [C.userId])).toEqual([]);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "staff.photo.requireAcknowledgement",
        value: false,
      },
      as(N.owner),
    );
    expect(await links(guardian, [C.userId])).toHaveLength(1);
  });

  it("fails safe: an unreadable acknowledgement is initials for a family, never for staff", async () => {
    const N = await academy("sphfs");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await unacknowledged(N, rev.auth, "Fadi Failsafe");
    await acknowledgeNotice(C.auth);
    const guardian = authAs({ tenantID: N.tenantId, grants: [grant("guardian", N.rootPath)] });
    vi.spyOn(settings, "memberAnswers").mockRejectedValue(new Error("settings unavailable"));
    expect(await links(guardian, [C.userId])).toEqual([]);
    expect(await links(rev.auth, [C.userId])).toHaveLength(1);
  });
});

describe("ACA-2935: the 15-minute leaver check (a lost event, a grant that ended by its date)", () => {
  /** A run one cycle later: the lag has passed every change made so far. */
  const nextRun = () => new Date(Date.now() + LEAVER_CHECK_LAG_MS + 1000);
  const fiveMinutesAgo = () => new Date(Date.now() - 5 * 60_000);
  const guardianOf = (t: Academy) =>
    authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)], name: "Gwen" });
  const repairAlerts = (calls: unknown[][]) =>
    calls
      .map(([m]) => m as { action: string })
      .filter((m) => m.action === "consistency.staff_photo_leavers_repaired");
  /** Change a grant in iam's table directly: the change lands, its grant-changed event never does. */
  const silently = async (t: Academy, grantId: string, set: string) =>
    withTenant(await iamOrm(), { tenantID: t.tenantId }, (em) =>
      em.execute(`UPDATE grants SET ${set} WHERE id = ?::uuid`, [fromPublicId("grant", grantId)]),
    );

  it("takes down a leaver whose event was lost within one run; current staff untouched; a second run is a no-op", async () => {
    const C = await academy("sphlc");
    const rev = await member(C, "admin", "Remy Reviewer");
    const since = fiveMinutesAgo();
    const stay = await approvedStaff(C, rev.auth, "coach", "Sana Stays");
    const gone = await approvedStaff(C, rev.auth, "front_desk", "Lior Lost");
    await silently(C, gone.grantId, "revoked_at = now(), updated_at = now()");
    const guardian = guardianOf(C);
    // The event was lost: nothing took the photo down yet.
    expect(await leftAt(C, gone.staffId)).toBeNull();

    const audits = vi.spyOn(auditRecorded, "publish");
    const first = await checkStaffPhotoLeavers(nextRun(), { since, tenantIds: [C.tenantId] });
    expect(first).toMatchObject({ academies: 1, left: 1, back: 0, failed: 0, full: false });
    expect(await leftAt(C, gone.staffId)).not.toBeNull();
    expect(await links(guardian, [gone.userId])).toEqual([]);
    // Current staff are untouched (their grants changed in the window too, they are staff now).
    expect(await leftAt(C, stay.staffId)).toBeNull();
    expect(await links(guardian, [stay.userId])).toHaveLength(1);
    // Ops hears of it once, with counts only (never a person, a staff record or a file).
    const alerts = repairAlerts(audits.mock.calls);
    expect(alerts).toHaveLength(1);
    const text = JSON.stringify(alerts[0]);
    for (const id of [gone.userId, gone.staffId, gone.file, stay.userId, stay.staffId])
      expect(text).not.toContain(id);
    expect(text).not.toMatch(/Lior|Sana/);

    // A second run over the same window changes nothing and raises nothing.
    audits.mockClear();
    const second = await checkStaffPhotoLeavers(nextRun(), { since, tenantIds: [C.tenantId] });
    expect(second).toMatchObject({ left: 0, back: 0, failed: 0, full: false });
    expect(repairAlerts(audits.mock.calls)).toHaveLength(0);
    expect(await links(guardian, [stay.userId])).toHaveLength(1);
    expect(await links(guardian, [gone.userId])).toEqual([]);
  });

  it("a grant that ended by its date (no event is ever sent) is taken down in the next run", async () => {
    const C = await academy("sphle");
    const rev = await member(C, "admin", "Rina Reviewer");
    const since = fiveMinutesAgo();
    const ended = await approvedStaff(C, rev.auth, "front_desk", "Ezra Ended");
    await silently(
      C,
      ended.grantId,
      "starts_at = now() - interval '2 days', expires_at = now() - interval '10 seconds'",
    );
    const r = await checkStaffPhotoLeavers(nextRun(), { since, tenantIds: [C.tenantId] });
    expect(r).toMatchObject({ left: 1, failed: 0 });
    expect(await links(guardianOf(C), [ended.userId])).toEqual([]);
  });

  it("never takes down a current member: a leaving date in the future, or none at all (CTO r2)", async () => {
    const C = await academy("sphlk");
    const rev = await member(C, "admin", "Kira Reviewer");
    const since = fiveMinutesAgo();
    const future = await approvedStaff(C, rev.auth, "coach", "Fern Future");
    const open = await approvedStaff(C, rev.auth, "front_desk", "Omar Open");
    const gone = await approvedStaff(C, rev.auth, "coach", "Gus Gone");
    // Every grant changes in the window, so the check looks at all three; no event is sent.
    await silently(
      C,
      future.grantId,
      "expires_at = now() + interval '30 days', updated_at = now()",
    );
    await silently(C, open.grantId, "expires_at = NULL, updated_at = now()");
    await silently(
      C,
      gone.grantId,
      "expires_at = now() - interval '10 seconds', updated_at = now()",
    );
    const guardian = guardianOf(C);

    const audits = vi.spyOn(auditRecorded, "publish");
    const r = await checkStaffPhotoLeavers(nextRun(), { since, tenantIds: [C.tenantId] });
    expect(r).toMatchObject({ academies: 1, left: 1, back: 0, failed: 0 });
    // The two current members keep their photos, in the app and on the website.
    for (const m of [future, open]) {
      expect(await leftAt(C, m.staffId)).toBeNull();
      expect(await links(guardian, [m.userId])).toHaveLength(1);
    }
    expect(await leftAt(C, gone.staffId)).not.toBeNull();
    // The alert counts the one leaver only.
    const alerts = repairAlerts(audits.mock.calls) as unknown as {
      changes: { field: string; after: unknown }[];
    }[];
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.changes).toContainEqual(expect.objectContaining({ field: "left", after: 1 }));

    // A run with only current members in its window changes nothing and raises nothing.
    audits.mockClear();
    await silently(
      C,
      future.grantId,
      "expires_at = now() + interval '60 days', updated_at = now()",
    );
    const again = await checkStaffPhotoLeavers(new Date(Date.now() + LEAVER_CHECK_LAG_MS + 2000), {
      since: new Date(Date.now() - 1000),
      tenantIds: [C.tenantId],
    });
    expect(again).toMatchObject({ left: 0, back: 0, failed: 0 });
    expect(repairAlerts(audits.mock.calls)).toHaveLength(0);
    expect(await leftAt(C, future.staffId)).toBeNull();
    expect(await links(guardian, [future.userId])).toHaveLength(1);
  });

  it("each run logs one line of counts only, never a name or an id (CTO r2)", async () => {
    const C = await academy("sphlg");
    const rev = await member(C, "admin", "Lena Reviewer");
    const since = fiveMinutesAgo();
    const stay = await approvedStaff(C, rev.auth, "coach", "Sven Stays");
    const gone = await approvedStaff(C, rev.auth, "front_desk", "Lotte Left");
    await silently(C, stay.grantId, "updated_at = now()");
    await silently(C, gone.grantId, "revoked_at = now(), updated_at = now()");

    logged.length = 0;
    const r = await checkStaffPhotoLeavers(nextRun(), { since, tenantIds: [C.tenantId] });
    expect(r).toMatchObject({ left: 1, failed: 0 });
    const runLines = logged.filter((l) => l.msg === "staff photo leaver check ran");
    expect(runLines).toHaveLength(1);
    const fields = runLines[0]!.fields as Record<string, unknown>;
    // The payload's shape: exactly the listed fields, numbers and the full flag.
    expect(Object.keys(fields).sort()).toEqual([...LEAVER_CHECK_LOG_FIELDS].sort());
    expect(fields).toEqual({ academies: 1, left: 1, back: 0, failed: 0, full: false });
    // Nothing logged during the run names anyone or carries an id of theirs (or the academy's).
    const text = JSON.stringify(logged);
    for (const id of [
      C.tenantId,
      stay.userId,
      stay.staffId,
      stay.file,
      gone.userId,
      gone.staffId,
      gone.file,
    ])
      expect(text).not.toContain(id);
    expect(text).not.toMatch(/Sven|Lotte/);

    // A failed academy is counted, never named: no academy id and no error text in the log.
    logged.length = 0;
    vi.spyOn(iam, "activeStaff").mockRejectedValueOnce(
      new Error(`activeStaff failed for ${C.tenantId} / ${stay.userId}`),
    );
    await silently(C, stay.grantId, "updated_at = now()");
    const failed = await checkStaffPhotoLeavers(new Date(Date.now() + LEAVER_CHECK_LAG_MS + 2000), {
      since: new Date(Date.now() - 1000),
      tenantIds: [C.tenantId],
    });
    expect(failed).toMatchObject({ failed: 1 });
    const failText = JSON.stringify(logged);
    expect(failText).not.toContain(C.tenantId);
    expect(failText).not.toContain(stay.userId);
    expect(logged.filter((l) => l.msg === "staff photo leaver check ran")).toEqual([
      expect.objectContaining({
        level: "warn",
        fields: { academies: 0, left: 0, back: 0, failed: 1, full: false },
      }),
    ]);
  });

  it("reads only what changed in the window: an academy with no change costs nothing", async () => {
    const C = await academy("sphlq");
    const rev = await member(C, "admin", "Quin Reviewer");
    await approvedStaff(C, rev.auth, "coach", "Cal Calm");
    const staffNowCalls = vi.spyOn(iam, "activeStaff");
    const r = await checkStaffPhotoLeavers(nextRun(), {
      since: new Date(Date.now() + 500),
      tenantIds: [C.tenantId],
    });
    expect(r).toMatchObject({ academies: 0, left: 0, back: 0, failed: 0 });
    expect(staffNowCalls).not.toHaveBeenCalled();
  });
});

/* ACA-683 promotion #8b: the media library's family-facing uses (Showcase) ask for the notice. */
describe("the media library check names staff photos waiting for the notice (Showcase)", () => {
  async function waiting(t: Academy, reviewer: AuthData, name: string) {
    const m = await member(t, "coach", name, newPublicId("user"), false);
    const fileId = await upload(m.auth);
    const staffId = (await submit(m.auth, fileId)).staffId!;
    await review(reviewer, staffId, fileId, "approve");
    return { ...m, item: { fileId, ownerId: staffId } };
  }
  const shown = (t: Academy, item: { fileId: string; ownerId: string }, forFamilies?: boolean) =>
    tenancy.staffPhotosShown({
      tenantId: t.tenantId,
      items: [item],
      ...(forFamilies === undefined ? {} : { forFamilies }),
    });

  it("before the acknowledgement it is shown but waiting; after it, it doesn't wait", async () => {
    const N = await academy("spsc");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await waiting(N, rev.auth, "Sami Showcase");
    expect(await shown(N, C.item, true)).toEqual({
      fileIds: [C.item.fileId],
      noticePending: [C.item.fileId],
    });
    // The staff media library (no forFamilies) is unchanged.
    expect(await shown(N, C.item)).toEqual({ fileIds: [C.item.fileId], noticePending: [] });
    await acknowledgeNotice(C.auth);
    expect(await shown(N, C.item, true)).toEqual({
      fileIds: [C.item.fileId],
      noticePending: [],
    });
  });

  it("with the academy setting off nothing waits", async () => {
    const N = await academy("spscoff");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await waiting(N, rev.auth, "Omar Off");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "staff.photo.requireAcknowledgement",
        value: false,
      },
      as(N.owner),
    );
    expect((await shown(N, C.item, true)).noticePending).toEqual([]);
  });

  it("fails safe: an unreadable acknowledgement is waiting", async () => {
    const N = await academy("spscfs");
    const rev = await member(N, "admin", "Rhea Reviewer");
    const C = await waiting(N, rev.auth, "Fadi Failsafe");
    await acknowledgeNotice(C.auth);
    vi.spyOn(settings, "memberAnswers").mockRejectedValue(new Error("settings unavailable"));
    expect((await shown(N, C.item, true)).noticePending).toEqual([C.item.fileId]);
  });
});

/*
 * ACA-683 promotion #8d d5 (Encore, written for the test track; not run on box 1): the person's
 * staff photo hashes go in the same step as their photo files: `finish()` calls
 * `files.removeStaffPhotoHashes` after `removeOwnedFiles` succeeded (the 30-day leaver purge, a
 * late return, the account erasure), whatever the flag says; a failure keeps the row and is
 * retried like a failed file deletion. What files deletes (only rows of gone files, never another
 * person's or academy's) is in files' staff-photo-hash-erasure.test.ts and the pure tests.
 */
describe("ACA-683 #8d d5: a person's photo hashes go with their purge", () => {
  const removeHashes = () => vi.spyOn(files, "removeStaffPhotoHashes");

  async function pastDueNow(t: Academy, staffId: string) {
    await withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
      await em.execute(
        `UPDATE staff_official_photos SET left_at = now() - interval '31 days' WHERE staff_id = ?::uuid`,
        [fromPublicId("staff", staffId)],
      );
      await em.execute(
        `INSERT INTO staff_photo_purge_schedule (tenant_id, due_on) VALUES (?::uuid, current_date)
         ON CONFLICT (tenant_id) DO UPDATE SET due_on = EXCLUDED.due_on`,
        [fromPublicId("tenant", t.tenantId)],
      );
    });
  }

  it("a return inside 30 days keeps them; the day-30 purge removes them after the files", async () => {
    const P = await academy("sphd5a");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Lena Leaver");
    const hashes = removeHashes();
    const order: string[] = [];
    const realFiles = files.removeOwnedFiles;
    vi.spyOn(files, "removeOwnedFiles").mockImplementation(async (...args) => {
      order.push("files");
      return realFiles(...args);
    });
    hashes.mockImplementation(async () => {
      order.push("hashes");
      return { removed: 0 };
    });
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const day29 = new Date(Date.now() + 29 * DAY);
    expect((await sweepStaffPhotoPurge(day29, { tenantIds: [P.tenantId] })).removed).toBe(0);
    expect(hashes).not.toHaveBeenCalled();
    const day31 = new Date(Date.now() + 31 * DAY);
    expect((await sweepStaffPhotoPurge(day31, { tenantIds: [P.tenantId] })).removed).toBe(1);
    expect(hashes).toHaveBeenCalledWith({ staffIds: [L.staffId] }, expect.anything());
    expect(order.slice(-2)).toEqual(["files", "hashes"]);
  });

  it("a failed hash removal keeps the row; the next sweep retries and finishes it", async () => {
    const P = await academy("sphd5r");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const L = await approvedStaff(P, rev.auth, "front_desk", "Rita Retry");
    await iam.revokeGrant({ id: L.grantId }, as(P.owner));
    await onStaffPhotoGrantChanged(grantMsg(P, "revoked", L.userId, "front_desk"));
    const later = new Date(Date.now() + 31 * DAY);
    removeHashes().mockRejectedValueOnce(new Error("files unavailable"));
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).removed).toBe(0);
    expect(await rowCount(P, L.userId)).toBe(1);
    vi.restoreAllMocks();
    const hashes = removeHashes();
    expect((await sweepStaffPhotoPurge(later, { tenantIds: [P.tenantId] })).removed).toBe(1);
    expect(hashes).toHaveBeenCalledWith({ staffIds: [L.staffId] }, expect.anything());
    expect(await rowCount(P, L.userId)).toBe(0);
  });

  it("a late return removes the old photos' hashes before the new photo starts", async () => {
    const P = await academy("sphd5l");
    const rev = await member(P, "admin", "Rhea Reviewer");
    const R = await approvedStaff(P, rev.auth, "front_desk", "Leo Late");
    await pastDueNow(P, R.staffId);
    const hashes = removeHashes();
    expect((await submit(R.auth, await upload(R.auth))).status).toBe("pending");
    expect(hashes).toHaveBeenCalledWith({ staffIds: [R.staffId] }, expect.anything());
  });

  it("the account erasure removes them for every claimed row, with the flag off", async () => {
    const E = await academy("sphd5e");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Xavi Erased");
    // The flag is off by default everywhere: deletion does not ask it.
    const hashes = removeHashes();
    expect(await onStaffPhotoAccountErased({ version: 1, userId: X.userId })).toEqual({
      removed: 1,
    });
    expect(hashes).toHaveBeenCalledWith({ staffIds: [X.staffId] }, expect.anything());
  });

  it("an erasure whose hash removal fails is redelivered and keeps the row due", async () => {
    const E = await academy("sphd5f");
    const rev = await member(E, "admin", "Rhea Reviewer");
    const X = await approvedStaff(E, rev.auth, "front_desk", "Faye Fails");
    removeHashes().mockRejectedValue(new Error("files unavailable"));
    await expect(onStaffPhotoAccountErased({ version: 1, userId: X.userId })).rejects.toThrow();
    expect(await rowCount(E, X.userId)).toBe(1);
    vi.restoreAllMocks();
    expect(await onStaffPhotoAccountErased({ version: 1, userId: X.userId })).toEqual({
      removed: 1,
    });
  });
});
