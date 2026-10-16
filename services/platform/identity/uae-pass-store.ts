import { error, info } from "encore.dev/log";

import { db } from "./db";
import { isIdVerified, type UaePassIdentity, type UaePassUserType } from "./uae-pass";

/*
 * uae_pass_identities (migration 16, ADR 0012): the attributes UAE PASS verified for a user.
 * Global by design; every read here is keyed by the caller's own user id (or, for the duplicate
 * check, by the Emirates ID hash, answering only a user id to the gate). The sealed Emirates ID is
 * never selected by a read: only its last 4 digits leave this file.
 *
 * Ids here are Better Auth's internal user ids (`user.id`), as the account hooks see them.
 */

export interface UaePassIdentityView {
  userType: UaePassUserType;
  /** SOP2 / SOP3: the Emirates ID was verified by UAE PASS. */
  idVerified: boolean;
  fullNameEn: string | null;
  fullNameAr: string | null;
  firstNameEn: string | null;
  lastNameEn: string | null;
  firstNameAr: string | null;
  lastNameAr: string | null;
  nationalityEn: string | null;
  nationalityAr: string | null;
  gender: string | null;
  email: string | null;
  mobile: string | null;
  /** "•••• 1234", or null without a verified Emirates ID. Never the number. */
  emiratesIdMasked: string | null;
  linkedAt: string;
  refreshedAt: string;
}

/** The user an Emirates ID hash already verifies, or null. */
export async function userWithIdnHash(hash: string): Promise<string | null> {
  const row = await db.queryRow<{ user_id: string }>`
    SELECT user_id FROM uae_pass_identities WHERE idn_hash = ${hash}`;
  return row?.user_id ?? null;
}

/**
 * Insert or refresh the user's verified attributes after Better Auth wrote the UAE PASS link.
 * A later sign-in replaces every attribute (UAE PASS is the source of truth for them), including
 * the user type: an account downgraded to SOP1 loses its Emirates ID here.
 */
export async function saveUaePassIdentity(userId: string, i: UaePassIdentity): Promise<void> {
  const a = i.attributes;
  const idn = isIdVerified(i.userType) ? i.idn : null;
  await db.exec`
    INSERT INTO uae_pass_identities (
      user_id, subject, user_type,
      full_name_en, full_name_ar, first_name_en, last_name_en, first_name_ar, last_name_ar,
      nationality_en, nationality_ar, gender, email, mobile,
      idn_key_id, idn_sealed, idn_hash, idn_last4, linked_at, refreshed_at
    ) VALUES (
      ${userId}, ${i.subject}, ${i.userType},
      ${a.fullNameEn}, ${a.fullNameAr}, ${a.firstNameEn}, ${a.lastNameEn}, ${a.firstNameAr}, ${a.lastNameAr},
      ${a.nationalityEn}, ${a.nationalityAr}, ${a.gender}, ${a.email}, ${a.mobile},
      ${idn?.keyId ?? null}, ${idn?.sealed ?? null}, ${idn?.hash ?? null}, ${idn?.last4 ?? null},
      now(), now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      subject = EXCLUDED.subject,
      user_type = EXCLUDED.user_type,
      full_name_en = EXCLUDED.full_name_en,
      full_name_ar = EXCLUDED.full_name_ar,
      first_name_en = EXCLUDED.first_name_en,
      last_name_en = EXCLUDED.last_name_en,
      first_name_ar = EXCLUDED.first_name_ar,
      last_name_ar = EXCLUDED.last_name_ar,
      nationality_en = EXCLUDED.nationality_en,
      nationality_ar = EXCLUDED.nationality_ar,
      gender = EXCLUDED.gender,
      email = EXCLUDED.email,
      mobile = EXCLUDED.mobile,
      idn_key_id = EXCLUDED.idn_key_id,
      idn_sealed = EXCLUDED.idn_sealed,
      idn_hash = EXCLUDED.idn_hash,
      idn_last4 = EXCLUDED.idn_last4,
      refreshed_at = now()`;
}

/** Remove the user's verified attributes (unlink; the erasure job deletes them in its own tx). */
export async function deleteUaePassIdentity(userId: string): Promise<void> {
  await db.exec`DELETE FROM uae_pass_identities WHERE user_id = ${userId}`;
}

type Row = {
  user_type: UaePassUserType;
  full_name_en: string | null;
  full_name_ar: string | null;
  first_name_en: string | null;
  last_name_en: string | null;
  first_name_ar: string | null;
  last_name_ar: string | null;
  nationality_en: string | null;
  nationality_ar: string | null;
  gender: string | null;
  email: string | null;
  mobile: string | null;
  idn_last4: string | null;
  linked_at: Date;
  refreshed_at: Date;
};

/** The user's own verified identity (masked), or null when UAE PASS isn't linked. */
export async function uaePassIdentityOf(userId: string): Promise<UaePassIdentityView | null> {
  const r = await db.queryRow<Row>`
    SELECT user_type, full_name_en, full_name_ar, first_name_en, last_name_en, first_name_ar,
           last_name_ar, nationality_en, nationality_ar, gender, email, mobile, idn_last4,
           linked_at, refreshed_at
      FROM uae_pass_identities i
     WHERE i.user_id = ${userId}
       AND EXISTS (SELECT 1 FROM "account" a
                    WHERE a."userId" = i.user_id AND a."providerId" = 'uaepass'
                      AND a."accountId" = i.subject)`;
  if (!r) return null;
  return {
    userType: r.user_type,
    idVerified: isIdVerified(r.user_type),
    fullNameEn: r.full_name_en,
    fullNameAr: r.full_name_ar,
    firstNameEn: r.first_name_en,
    lastNameEn: r.last_name_en,
    firstNameAr: r.first_name_ar,
    lastNameAr: r.last_name_ar,
    nationalityEn: r.nationality_en,
    nationalityAr: r.nationality_ar,
    gender: r.gender,
    email: r.email,
    mobile: r.mobile,
    emiratesIdMasked: r.idn_last4 ? `•••• ${r.idn_last4}` : null,
    linkedAt: r.linked_at.toISOString(),
    refreshedAt: r.refreshed_at.toISOString(),
  };
}

/**
 * Better Auth account hooks for the UAE PASS link (wired in better-auth.ts). Errors are logged
 * by code only (never the profile) and never fail the sign-in: the link stands, and the next
 * UAE PASS sign-in refreshes the attributes.
 */
export async function persistAfterAccountWrite(
  account: { userId: string; accountId: string },
  identity: UaePassIdentity | null,
): Promise<void> {
  if (!identity || identity.subject !== account.accountId) return;
  try {
    await saveUaePassIdentity(account.userId, identity);
    info("uae pass identity saved", { userType: identity.userType });
  } catch (e) {
    const code = (e as { code?: string }).code ?? "unknown";
    error("uae pass identity not saved", { code });
  }
}
