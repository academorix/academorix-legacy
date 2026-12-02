import { createHash } from "node:crypto";

import { STAFF_PHOTO_REUSE_CONSENT_VERSION } from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files, identity } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import type { Caller, Idem } from "../../tenancy/actions/console.action";
import { getOrm } from "../../../database/orm";
import {
  STAFF_PHOTO_PURPOSE,
  isStaffNowFor,
  myStaffPhotoView,
  ownStaffRecordFor,
  submitOwnStaffPhoto,
  type MyStaffPhotoWire,
} from "./staff-photos.action";
import { gate } from "../../tenancy/actions/gate";

/*
 * Reusing one's own approved official photo in another academy (ACA-1473, CTO ruling 26 Nov).
 *
 * Only the person starts it, from academy B (the academy they are signed in to), picking one of
 * THEIR OWN approved photos from another academy A they belong to. There is no endpoint that takes
 * another person: a reviewer or an admin can't start a reuse for anyone (the person is always the
 * session's user). The photo is a fresh copy (files `copyStaffPhoto`: a new file in B, uploaded by
 * the person, scanned by B), recorded with the consent text the person agreed to, naming A and B,
 * and it arrives in B as a waiting photo for B's reviewers (the ordinary submit path, so B's
 * reviewers hear of it and nobody approves it for them). A is never written to and never told,
 * and nothing links the copies afterwards: no source id is kept anywhere in B, so erasing either
 * leaves the other as it is.
 *
 *   photosElsewhere      GET  /tenancy/staff/me/photo/elsewhere — the caller's approved photos in
 *                        their OTHER academies, by academy name, read across their own
 *                        memberships only (identity `myMemberships`), each as a 5-minute link to
 *                        its derived 256 px copy for them alone.
 *   reuseMyStaffPhoto    POST /tenancy/staff/me/photo/reuse — "use this photo" with `consent: true`
 *                        and the `consentVersion` of the wording the client showed.
 *
 * Stored in B: `staff_photo_reuse_consents` (who, their staff record, the text version and the
 * exact sentence they agreed to, when). The audit records the staff id and the consent id only.
 *
 * Consent comes first (CTO ruling 28 Nov): a yes to another wording than the current one is
 * refused (`failed_precondition`, the client asks again), and the consent row is written BEFORE
 * the copy, in the same idempotent unit. If the copy or the audit fails, the copy (object and
 * file row) and the consent row are removed again, so nothing of the attempt stays in B.
 */

/**
 * The consent sentence's version; a change to `reuseConsentText` (and the console's
 * `console.staffPhoto.reuse.consentBody`) bumps it in `@academorix/domain`.
 */
export const REUSE_CONSENT_VERSION = STAFF_PHOTO_REUSE_CONSENT_VERSION;

/** Steps a test can fail on purpose (`_staffPhotoReuseFault`). */
export type StaffPhotoReuseFaultPoint = "consent" | "audit";

/**
 * Test seam, never set in production: awaited just before the consent row is inserted (inside its
 * transaction) and just before the reuse is audited, so a test can make that step throw.
 */
export const _staffPhotoReuseFault: {
  at?: (point: StaffPhotoReuseFaultPoint, tenantId: string) => Promise<void>;
} = {};
const faultAt = async (point: StaffPhotoReuseFaultPoint, tenantId: string) => {
  await _staffPhotoReuseFault.at?.(point, tenantId);
};

/** Academies read per request (a person belongs to a handful). */
const MAX_ACADEMIES = 50;

/** The sentence the person agrees to (the console shows the same words, translated). */
export const reuseConsentText = (from: string, to: string): string =>
  `I agree that a copy of my approved official photo from ${from} is added to ${to}, where it ` +
  `waits for ${to}'s review. ${from} is not told, and the two copies are not linked.`;

export interface StaffPhotoElsewhereWire {
  /** The other academy (one of the caller's own memberships). */
  academyId: string;
  academyName: string;
  approvedAt: string;
  /** Their approved photo there, 256 px, signed for 5 minutes (null while it can't be signed). */
  url: string | null;
  expiresAt: string | null;
}

export interface StaffPhotosElsewhereWire {
  /** This academy's name (B), for the consent sentence. */
  academyName: string;
  consentVersion: string;
  photos: StaffPhotoElsewhereWire[];
}

interface Source {
  tenantId: string;
  staffId: string;
  fileId: string;
  approvedAt: string;
}

const iso = (d: Date | string) => new Date(d).toISOString();

/** Academy names by public tenant id (the global registry; names only). */
async function namesOf(tenantIds: readonly string[]): Promise<Map<string, string>> {
  if (!tenantIds.length) return new Map();
  const rows = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global the tenant registry, names of the caller's own academies only.
    em.execute<{ id: string; name: string }[]>(
      `SELECT id::text, name FROM tenants WHERE id = ANY(?::uuid[]) AND status = 'active'`,
      [`{${tenantIds.map((t) => fromPublicId("tenant", t)).join(",")}}`],
    ),
  );
  return new Map(rows.map((r) => [toPublicId("tenant", r.id), r.name]));
}

/**
 * The caller's own approved photo in one academy: their active staff record there and its
 * approved photo while they still hold a staff role (`left_at` empty). Read under THAT academy's
 * RLS, for the caller's own user id only.
 */
async function ownApprovedIn(tenantId: string, userId: string): Promise<Source | null> {
  const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ staff_id: string; approved_file_id: string; approved_at: Date | string }[]>(
      `SELECT p.staff_id::text, p.approved_file_id::text, p.approved_at
         FROM staff_official_photos p
         JOIN structure_staff s ON s.tenant_id = p.tenant_id AND s.staff_id = p.staff_id
        WHERE p.user_id = ?::uuid AND p.approved_file_id IS NOT NULL AND p.left_at IS NULL
          AND s.profile->>'userId' = ? AND s.profile->>'status' = 'active'
        ORDER BY p.approved_at DESC LIMIT 1`,
      [fromPublicId("user", userId), userId],
    ),
  );
  return r
    ? {
        tenantId,
        staffId: toPublicId("staff", r.staff_id),
        fileId: toPublicId("file", r.approved_file_id),
        approvedAt: iso(r.approved_at),
      }
    : null;
}

/** The caller's other academies (their own active memberships, this one left out). */
async function otherAcademies(a: Caller): Promise<string[]> {
  const { memberships } = await identity.myMemberships();
  return [...new Set(memberships.map((m) => m.tenantId))]
    .filter((t) => t !== a.tenantID && !!tryFromPublicId("tenant", t))
    .slice(0, MAX_ACADEMIES);
}

/** The caller's approved photos in their other academies, newest first. */
async function sourcesOf(a: Caller): Promise<Source[]> {
  const others = await otherAcademies(a);
  const found = await Promise.all(others.map((t) => ownApprovedIn(t, a.userID)));
  return found
    .filter((s): s is Source => s !== null)
    .sort((p, q) => q.approvedAt.localeCompare(p.approvedAt));
}

/** A 5-minute link to the source's 256 px copy, signed in its own academy for the person only. */
async function previewOf(a: Caller, s: Source) {
  try {
    const { urls } = await files.ownedFileUrls(
      {
        items: [{ fileId: s.fileId, ownerId: s.staffId }],
        purpose: STAFF_PHOTO_PURPOSE,
        variant: "256",
      },
      // No `name`: a member's name never rides in AuthData (ACA-2952).
      { authData: authAs({ tenantID: s.tenantId, userID: a.userID }) },
    );
    return urls[0] ?? null;
  } catch (e) {
    warn("staff photo reuse: preview not signed", {
      reason: e instanceof Error ? e.name : "unknown",
    });
    return null;
  }
}

/**
 * `GET /tenancy/staff/me/photo/elsewhere` — the caller's own approved official photos in their
 * other academies (ACA-1473), by academy name, for the "Use a photo from another academy" step on
 * My profile. Read across the caller's own memberships only; an academy they left, a waiting or
 * rejected photo, or someone else's is never listed. Empty for someone who holds no staff role
 * here (only staff add an official photo).
 */
export const photosElsewhere = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/staff/me/photo/elsewhere",
  },
  async (): Promise<StaffPhotosElsewhereWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      const here = (await namesOf([a.tenantID])).get(a.tenantID) ?? "";
      if (!(await isStaffNowFor(a)))
        return { academyName: here, consentVersion: REUSE_CONSENT_VERSION, photos: [] };
      const sources = await sourcesOf(a);
      const names = await namesOf(sources.map((s) => s.tenantId));
      const listed = sources.filter((s) => names.has(s.tenantId));
      const links = await Promise.all(listed.map((s) => previewOf(a, s)));
      return {
        academyName: here,
        consentVersion: REUSE_CONSENT_VERSION,
        photos: listed.map((s, i) => ({
          academyId: s.tenantId,
          academyName: names.get(s.tenantId)!,
          approvedAt: s.approvedAt,
          url: links[i]?.url ?? null,
          expiresAt: links[i]?.expiresAt ?? null,
        })),
      };
    }),
);

/**
 * `POST /tenancy/staff/me/photo/reuse` — "Use this photo": copy the caller's own approved photo
 * from `fromAcademyId` (one of their memberships) into this academy as their WAITING photo, after
 * they agreed to the consent sentence (`consent: true`) in the wording `consentVersion` (the
 * version the client showed). A missing or older version is `failed_precondition`
 * (`tenancy_staff_photo_reuse_consent_changed`): the client shows the current wording and asks
 * again. Needs a staff role here. Another academy's id, one they don't belong to, or one where
 * they have no approved photo is `not_found` (no existence leak). The answer is the caller's photo
 * here as it is now (a retry included).
 */
export const reuseMyStaffPhoto = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/staff/me/photo/reuse",
  },
  async (
    req: Idem & { fromAcademyId: string; consent: boolean; consentVersion?: string },
  ): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      fromPublicId("tenant", req.fromAcademyId);
      if (req.consent !== true)
        throw coded.invalidArgument(
          "tenancy_staff_photo_reuse_consent_needed",
          "Agree to copying the photo before using it here",
        );
      // A yes counts only for the wording in force: never stored against another version.
      if (req.consentVersion !== REUSE_CONSENT_VERSION)
        throw coded.failedPrecondition(
          "tenancy_staff_photo_reuse_consent_changed",
          "The consent wording has changed. Read it again and agree to use this photo",
        );
      if (req.fromAcademyId === a.tenantID)
        throw coded.invalidArgument(
          "tenancy_staff_photo_reuse_same_academy",
          "Choose a photo from another academy",
        );
      // Authorised before any stored outcome is looked at.
      if (!(await isStaffNowFor(a)))
        throw coded.permissionDenied(
          "tenancy_no_staff_role_in_this_academy",
          "Only staff of this academy add an official photo",
        );
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `reuseMyStaffPhoto:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await reuse(a, req.fromAcademyId, req.consentVersion!, req.idempotencyKey);
          return { done: true };
        },
      );
      return myStaffPhotoView(a);
    }),
);

/**
 * The consent row's id for one "Use this photo" (the caller and its idempotency key), so a retry
 * of the same request finds the row it wrote instead of writing a second one: the cache that
 * replays a stored answer is best-effort, the row is not.
 */
function consentIdFor(a: Caller, idempotencyKey: string): string {
  const h = createHash("sha256")
    .update(`staff-photo-reuse-consent\u0000${a.tenantID}\u0000${a.userID}\u0000${idempotencyKey}`)
    .digest("hex");
  // A name-based uuid (version 5 layout, RFC 4122 variant).
  const v = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function reuse(
  a: Caller,
  fromAcademyId: string,
  consentVersion: string,
  idempotencyKey: string,
) {
  const notFound = () =>
    coded.notFound("tenancy_staff_photo_reuse_not_found", "No approved photo of yours there");
  // One of the caller's own memberships, and only theirs.
  if (!(await otherAcademies(a)).includes(fromAcademyId)) throw notFound();
  const source = await ownApprovedIn(fromAcademyId, a.userID);
  const names = await namesOf([fromAcademyId, a.tenantID]);
  const from = names.get(fromAcademyId);
  const to = names.get(a.tenantID);
  if (!source || !from || !to) throw notFound();
  const orm = await getOrm();
  // Their staff record here (made if this is their first photo here): the consent row names it.
  const staffId = await ownStaffRecordFor(a);
  // 1. The consent, FIRST: the version they agreed to and the exact words, naming A and B.
  const consentId = consentIdFor(a, idempotencyKey);
  await withTenant(orm, a, async (em) => {
    await faultAt("consent", a.tenantID);
    await em.execute(
      `INSERT INTO staff_photo_reuse_consents
         (tenant_id, id, staff_id, user_id, text_version, consent_text)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?)
       ON CONFLICT (tenant_id, id) DO NOTHING`,
      [
        fromPublicId("tenant", a.tenantID),
        consentId,
        fromPublicId("staff", staffId),
        fromPublicId("user", a.userID),
        consentVersion,
        reuseConsentText(from, to),
      ],
    );
  });
  // 2. The copy, 3. its audit, 4. the ordinary submit (the waiting photo, B's reviewers told, the
  // audit `staff_photo.submitted`). A failure removes the copy and the consent again, unless the
  // copy is already B's photo (a retry after a lost answer): then both stay and a retry finishes.
  let fileId: string | null = null;
  try {
    const copy = await files.copyStaffPhoto({
      idempotencyKey,
      sourceTenantId: source.tenantId,
      sourceOwnerId: source.staffId,
      sourceFileId: source.fileId,
    });
    fileId = copy.fileId;
    await faultAt("audit", a.tenantID);
    await recordAudit(a, a.tenantID, {
      action: "staff_photo.reused",
      scopePath: a.grantedPaths[0]?.split(".")[0] ?? "",
      // Ids only: the staff record and the consent record; never the other academy or a file.
      target: { type: "staff", id: staffId },
      changes: [
        { field: "consentId", after: consentId, class: "internal" },
        { field: "consentVersion", after: consentVersion, class: "public" },
      ],
      idempotencyKey,
    });
    await submitOwnStaffPhoto(a, copy.fileId, idempotencyKey);
  } catch (e) {
    if (!fileId || !(await isPhotoOf(a, staffId, fileId))) await undo(a, consentId, idempotencyKey);
    throw e;
  }
}

/** Whether `fileId` is the staff record's waiting or approved photo here. */
async function isPhotoOf(a: Caller, staffId: string, fileId: string): Promise<boolean> {
  const [r] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT 1 AS n FROM staff_official_photos
        WHERE staff_id = ?::uuid AND (pending_file_id = ?::uuid OR approved_file_id = ?::uuid)`,
      [fromPublicId("staff", staffId), fromPublicId("file", fileId), fromPublicId("file", fileId)],
    ),
  );
  return !!r;
}

/**
 * A failed reuse leaves nothing in B: the copy (object and file row) goes first, then the consent
 * row. A copy that could not be removed keeps its consent row (a copy never stays without one);
 * the request's own error is what the caller sees either way.
 */
async function undo(a: Caller, consentId: string, idempotencyKey: string) {
  try {
    await files.discardStaffPhotoCopy({ idempotencyKey });
  } catch (e) {
    warn("staff photo reuse: copy not removed after a failure", {
      reason: e instanceof Error ? e.name : "unknown",
    });
    return;
  }
  await withTenant(await getOrm(), a, (em) =>
    em.execute(`DELETE FROM staff_photo_reuse_consents WHERE id = ?::uuid`, [consentId]),
  ).catch((e: unknown) =>
    warn("staff photo reuse: consent not removed after a failure", {
      reason: e instanceof Error ? e.name : "unknown",
    }),
  );
}
