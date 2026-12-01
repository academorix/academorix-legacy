import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { files } from "~encore/clients";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { getOrm } from "../../../database/orm";
import { initialsOnlyOwners } from "../../tenancy/actions/staff-photo-notice-gate";
import { staffPhotoNoticeReaders } from "../../tenancy/actions/staff-photo-notice-readers";

/*
 * Coaches' official photos on an academy website (sites revamp, content contract §4): the no-caller
 * twins of `GET /tenancy/staff/photos/links` (staff-photos.ts) for marketing's public site. The
 * same clause decides, word for word: an APPROVED photo (`approved_file_id IS NOT NULL`) of a
 * person who still holds a staff role here (`left_at IS NULL`) on an active staff record. A
 * pending, rejected, withdrawn or left photo never appears. Whether the coach is on the website at
 * all is their own yes (marketing's `marketing.website.showMe`), which marketing checks first:
 * these reads only state the photo facts and sign the EXIF-free derived copy, never the original.
 *
 *   siteStaffPhotos     which of these `stf_…` records have such a photo now.
 *   siteStaffPhotoUrl   a short-lived signed link to that photo's 256 or 1024 px copy, or null.
 *
 * Both internal with no caller: marketing passes the tenant it resolved from the website host
 * (never client input). No file id, user id or URL is kept anywhere by marketing.
 *
 * The staff notice line (ACA-683): while the academy asks for it, a coach who has not acknowledged
 * it is left out (the website draws their initials), as for families in the app. The public is
 * never staff; only the coach's own website profile (`viewerUserId`, marketing's caller) still
 * sees their own photo. An unknown state is initials (staff-photo-notice-gate.ts).
 */

/** Records read per call (a coaches section holds far fewer). */
export const MAX_SITE_STAFF_PHOTOS = 50;

/** The derived copy's bound: both sizes are made `fit: inside` this square (files/derive.ts). */
export const SITE_STAFF_PHOTO_BOUND = { "256": 256, "1024": 1024 } as const;

export type SiteStaffPhotoSize = keyof typeof SITE_STAFF_PHOTO_BOUND;

const PURPOSE = "staff_official_photo";

/** A Postgres uuid[] literal (the ORM would expand an array). */
const pgArray = (ids: readonly string[]): string => `{${ids.join(",")}}`;

/**
 * The approved photo rows of these staff records, by the links endpoint's clause, less the coaches
 * the notice gate keeps to initials for this viewer (the public unless `viewerUserId`).
 */
async function approvedRows(
  tenantId: string,
  staffUuids: readonly string[],
  viewerUserId: string | null = null,
): Promise<{ staff_id: string; approved_file_id: string }[]> {
  if (!staffUuids.length) return [];
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ staff_id: string; user_id: string; approved_file_id: string }[]>(
      `SELECT p.staff_id::text, p.user_id::text, p.approved_file_id::text
         FROM staff_official_photos p
         JOIN structure_staff s ON s.tenant_id = p.tenant_id AND s.staff_id = p.staff_id
        WHERE p.tenant_id = ?::uuid AND p.staff_id = ANY(?::uuid[])
          AND p.approved_file_id IS NOT NULL AND p.left_at IS NULL
          AND s.profile->>'status' = 'active'`,
      [fromPublicId("tenant", tenantId), pgArray(staffUuids)],
    ),
  );
  if (!rows.length) return [];
  const userOf = (r: { user_id: string }) => toPublicId("user", r.user_id);
  const initialsOnly = await initialsOnlyOwners(
    rows.map(userOf),
    { userId: viewerUserId },
    staffPhotoNoticeReaders(tenantId),
  );
  return rows
    .filter((r) => !initialsOnly.has(userOf(r)))
    .map((r) => ({ staff_id: r.staff_id, approved_file_id: r.approved_file_id }));
}

/**
 * `POST /internal/tenancy/site-staff-photos` — the records with an approved photo the website may
 * show now. `viewerUserId` (usr_…) only for a coach's own website profile, from marketing's caller
 * session: that coach's own photo then counts before their notice acknowledgement.
 */
export const siteStaffPhotos = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-staff-photos" },
  async (req: {
    tenantId: string;
    staffIds: string[];
    viewerUserId?: string;
  }): Promise<{ staffIds: string[] }> =>
    guard(async () => {
      const ids = [...new Set(req.staffIds)]
        .slice(0, MAX_SITE_STAFF_PHOTOS)
        .flatMap((r) => tryFromPublicId("staff", r) ?? []);
      const viewer =
        req.viewerUserId && tryFromPublicId("user", req.viewerUserId) ? req.viewerUserId : null;
      const rows = await approvedRows(req.tenantId, ids, viewer);
      const ok = new Set(rows.map((r) => toPublicId("staff", r.staff_id)));
      // The caller's order, each once.
      return { staffIds: [...new Set(req.staffIds)].filter((id) => ok.has(id)) };
    }),
);

/**
 * `POST /internal/tenancy/site-staff-photo-url` — a signed link (minutes) to the approved photo's
 * derived copy at `size`, re-checked now; null for anything else (no photo, pending, a leaver, an
 * inactive record, another academy's id, a copy not made yet).
 */
export const siteStaffPhotoUrl = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-staff-photo-url" },
  async (req: {
    tenantId: string;
    staffId: string;
    size: SiteStaffPhotoSize;
  }): Promise<{ url: string | null }> =>
    guard(async () => {
      const id = tryFromPublicId("staff", req.staffId);
      const size: SiteStaffPhotoSize = req.size === "1024" ? "1024" : "256";
      if (!id) return { url: null };
      const [row] = await approvedRows(req.tenantId, [id]);
      if (!row) return { url: null };
      const fileId = toPublicId("file", row.approved_file_id);
      const { urls } = await files.ownedFileUrls(
        { items: [{ fileId, ownerId: toPublicId("staff", id) }], purpose: PURPOSE, variant: size },
        { authData: authAs({ tenantID: req.tenantId, name: "Website" }) },
      );
      return { url: urls.find((u) => u.fileId === fileId)?.url ?? null };
    }),
);
