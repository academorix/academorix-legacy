import type { Idempotent, IsoDateTime, LocalizedText, OfficialRef } from "./common";

/*
 * THE OFFICIAL PHOTO of an authority member (ACA-1479): the photo an academy checks at the door.
 *
 * - The member uploads it themself (`createUpload` purpose `official_photo`, scanned, private) and sends it
 *   for approval with `submitOfficialPhoto`. A new photo replaces a waiting one; the approved one stays in use
 *   until the new one is approved.
 * - An administrator of the authority approves or refuses it (`decideOfficialPhoto`); they open it with
 *   `createDownload`, which is recorded. Nobody approves their own photo.
 * - The visited academy sees the assigned inspector's approved photo, with the name and the authority, through
 *   `getVisitInspectorPhoto`: only for a visit of its own, only from the visit notice (or, unannounced, from the
 *   inspector's arrival) until the visit closes. Every read signs a new short-lived link
 *   (`OFFICIAL_PHOTO_URL_SECONDS`) to the private file: there is never a public URL. Another academy, a visit
 *   before its notice and a closed visit all get `not_found`, the same answer as a visit that does not exist.
 */

export type OfficialPhotoState = "none" | "pending" | "approved" | "refused";

/** The member's own photo, as they and the administrators see its standing. */
export interface OfficialPhotoStatus {
  officialId: string;
  /** The photo waiting for a decision, else the last decision's outcome; `none` before any. */
  state: OfficialPhotoState;
  /** An approved photo is in use (also while a newer one waits). */
  approvedInUse: boolean;
  submittedAt: IsoDateTime | null;
  decidedAt: IsoDateTime | null;
  /** The administrator's reason (`refused` only), 10 to 300 characters. */
  refusedReason?: string;
}

/** A photo waiting for an administrator. */
export interface OfficialPhotoReview {
  official: OfficialRef;
  submittedAt: IsoDateTime;
  /** The private file (purpose `official_photo`); opened with `createDownload`. */
  fileId: string;
}

export interface SubmitOfficialPhotoInput extends Idempotent {
  /** An uploaded file of the caller's own, purpose `official_photo`, `clean`. */
  fileId: string;
}

export type OfficialPhotoDecision = "approve" | "refuse";

export interface DecideOfficialPhotoInput extends Idempotent {
  officialId: string;
  decision: OfficialPhotoDecision;
  /** Needed to refuse: 10 to 300 characters, shown to the member. */
  reason?: string;
}

/** What the visited academy sees of the inspector coming to it. */
export interface VisitInspectorPhoto {
  visitId: string;
  inspector: { name: LocalizedText; initials: string };
  authority: { name: LocalizedText; shortName: string };
  /** The approved photo, signed for this read only; `null` while none is approved. */
  photo: { url: string; expiresAt: IsoDateTime; lastsSeconds: number } | null;
}

/** How long the academy's link to the inspector's photo works. The page draws it at once and keeps nothing. */
export const OFFICIAL_PHOTO_URL_SECONDS = 60;
/** The reason an administrator gives to refuse a photo. */
export const OFFICIAL_PHOTO_REASON_MIN = 10;
export const OFFICIAL_PHOTO_REASON_MAX = 300;

export interface OfficialPhotoApi {
  /** The caller's own photo standing. */
  getMyOfficialPhoto(): Promise<OfficialPhotoStatus>;
  /**
   * Sends the caller's uploaded photo for approval. `not_found` for a file that is not the caller's own;
   * `invalid_argument` (`fileId`, reason `wrong_purpose`) for another purpose; `failed_precondition`
   * `scan_pending` while it is checked.
   */
  submitOfficialPhoto(input: SubmitOfficialPhotoInput): Promise<OfficialPhotoStatus>;
  /** The photos waiting for a decision. `permission_denied` for anyone but an administrator. */
  listOfficialPhotoReviews(): Promise<{ items: readonly OfficialPhotoReview[] }>;
  /**
   * Approves or refuses a waiting photo. `permission_denied` for anyone but an administrator, and for their
   * own photo (reason `own_photo`); `failed_precondition` `nothing_waiting`; `invalid_argument` (`reason`)
   * for a refusal without a reason of 10 to 300 characters.
   */
  decideOfficialPhoto(input: DecideOfficialPhotoInput): Promise<OfficialPhotoStatus>;
  /**
   * The academy's side: the assigned inspector of one of its visits, with their approved photo signed for this
   * read. `not_found` outside the window (another academy's visit, before the notice, after the close).
   */
  getVisitInspectorPhoto(query: { visitId: string }): Promise<VisitInspectorPhoto>;
}
