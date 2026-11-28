import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files, identity } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { authAs } from "../../lib/synthetic-auth";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import type { Caller, Idem } from "./console";
import { getOrm } from "./orm";
import {
  STAFF_PHOTO_PURPOSE,
  isStaffNowFor,
  myStaffPhotoView,
  submitOwnStaffPhoto,
  type MyStaffPhotoWire,
} from "./staff-photos";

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
 *   reuseMyStaffPhoto    POST /tenancy/staff/me/photo/reuse — "use this photo" with `consent: true`.
 *
 * Stored in B: `staff_photo_reuse_consents` (who, their staff record, the text version and the
 * exact sentence they agreed to, when). The audit records the staff id and the consent id only.
 */

/** The consent sentence's version; a change to `reuseConsentText` bumps it. */
export const REUSE_CONSENT_VERSION = "2026-11-27.v1";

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
      { authData: authAs({ tenantID: s.tenantId, userID: a.userID, name: a.displayName }) },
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
  { expose: true, auth: true, method: "GET", path: "/tenancy/staff/me/photo/elsewhere" },
  async (): Promise<StaffPhotosElsewhereWire> =>
    guard(async () => {
      const a = tenantCaller();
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
 * they agreed to the consent sentence (`consent: true`). Needs a staff role here. Another
 * academy's id, one they don't belong to, or one where they have no approved photo is `not_found`
 * (no existence leak). The answer is the caller's photo here as it is now (a retry included).
 */
export const reuseMyStaffPhoto = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/staff/me/photo/reuse" },
  async (req: Idem & { fromAcademyId: string; consent: boolean }): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("tenant", req.fromAcademyId);
      if (req.consent !== true)
        throw coded.invalidArgument(
          "tenancy_staff_photo_reuse_consent_needed",
          "Agree to copying the photo before using it here",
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
          await reuse(a, req.fromAcademyId, req.idempotencyKey);
          return { done: true };
        },
      );
      return myStaffPhotoView(a);
    }),
);

async function reuse(a: Caller, fromAcademyId: string, idempotencyKey: string) {
  const notFound = () =>
    coded.notFound("tenancy_staff_photo_reuse_not_found", "No approved photo of yours there");
  // One of the caller's own memberships, and only theirs.
  if (!(await otherAcademies(a)).includes(fromAcademyId)) throw notFound();
  const source = await ownApprovedIn(fromAcademyId, a.userID);
  const names = await namesOf([fromAcademyId, a.tenantID]);
  const from = names.get(fromAcademyId);
  const to = names.get(a.tenantID);
  if (!source || !from || !to) throw notFound();
  const { fileId } = await files.copyStaffPhoto({
    idempotencyKey,
    sourceTenantId: source.tenantId,
    sourceOwnerId: source.staffId,
    sourceFileId: source.fileId,
  });
  // The ordinary submit: the staff record (made if this is their first photo here), the waiting
  // photo, B's reviewers told, the audit `staff_photo.submitted`.
  const staffId = await submitOwnStaffPhoto(a, fileId, idempotencyKey);
  const consentId = await withTenant(await getOrm(), a, async (em) => {
    const [r] = await em.execute<{ id: string }[]>(
      `INSERT INTO staff_photo_reuse_consents
         (tenant_id, staff_id, user_id, text_version, consent_text)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?) RETURNING id::text`,
      [
        fromPublicId("tenant", a.tenantID),
        fromPublicId("staff", staffId),
        fromPublicId("user", a.userID),
        REUSE_CONSENT_VERSION,
        reuseConsentText(from, to),
      ],
    );
    return r!.id;
  });
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.reused",
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "",
    // Ids only: the staff record and the consent record; never the other academy or a file.
    target: { type: "staff", id: staffId },
    changes: [
      { field: "consentId", after: consentId, class: "internal" },
      { field: "consentVersion", after: REUSE_CONSENT_VERSION, class: "public" },
    ],
    idempotencyKey,
  });
}
