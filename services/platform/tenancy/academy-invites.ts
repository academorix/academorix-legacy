import { createHash, randomBytes } from "node:crypto";

import { foundingOffer, offerGrantRefusal, type OfferGrantRefusal } from "@academorix/domain";
import { normalizeEmail } from "@academorix/identity";
import { uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";

import { identity } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { billingCatalogue } from "./billing-catalogue";
import { db } from "./db";
import {
  assertGrantable,
  offerNow,
  offersHeld,
  recordGrant,
  releaseOrphanGrant,
  withOfferLock,
} from "./founding-grants";

/*
 * Operator-issued academy invites. Sign-up is open in every environment (owner decision, 23 Nov,
 * ACA-2170), so an invite is optional; were `envConfig().signupOpen` false, an academy would be
 * founded only with a valid, unused, unexpired invite code (`foundAcademy`). The
 * Support Service checks the Operator Flag + second factor before calling the internal endpoints
 * below; they are not exposed. Only the code's SHA-256 is stored; the code is returned once.
 */

export const INVITE_TTL_DAYS_DEFAULT = 14;
export const INVITE_TTL_DAYS_MAX = 90;
const CODE_SHAPE = /^[A-Za-z0-9_-]{22,64}$/;

const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

export const INVITE_REQUIRED_MESSAGE =
  "Creating an academy needs an invitation code from Academorix. Enter the code you were sent, or contact us for one.";
export const INVITE_REFUSED_MESSAGE =
  "That invitation code can't be used. It may be expired, already used, or meant for another email address.";

/**
 * Consume a code for `userId` / `email` atomically (one winner). The same refusal for unknown,
 * used, revoked, expired or someone else's code: nothing says which. Answers the invite id and the
 * founding offer it carries (L13), null when none or no longer in the catalogue.
 *
 * L13 review (finding 2): an offer invite becomes a grant in the same locked transaction, so the cap
 * counts it throughout. Past the offer's deadline (or, after an operator change, over its cap) the
 * academy is still founded, at list price: `offer` is null and `offerRefused` says why, for the
 * founding audit. The founder is never blocked by the offer.
 */
export async function redeemAcademyInvite(
  code: string | undefined,
  userId: string,
  email: string,
  now: Date = offerNow(),
): Promise<{
  id: string;
  offer: string | null;
  offerRefused: { key: string; reason: OfferGrantRefusal } | null;
}> {
  if (!code || typeof code !== "string" || !CODE_SHAPE.test(code.trim()))
    throw coded.failedPrecondition("tenancy_invite_required_message", INVITE_REQUIRED_MESSAGE);
  const hash = hashCode(code.trim());
  const peek = await db.queryRow<{ offer: string | null }>`
    SELECT offer FROM academy_invites WHERE code_hash = ${hash}`;
  const key = peek?.offer ?? null;
  const addr = normalizeEmail(email);
  const offers = (await billingCatalogue(now)).foundingOffers;
  if (!key || !foundingOffer(key, offers)) {
    const row = await db.queryRow<{ id: string; offer: string | null }>`
      UPDATE academy_invites SET redeemed_at = now(), redeemed_by = ${userId}
      WHERE code_hash = ${hash}
        AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at > now()
        AND (email IS NULL OR email = ${addr})
      RETURNING id, offer`;
    if (!row)
      throw coded.failedPrecondition("tenancy_invite_refused_message", INVITE_REFUSED_MESSAGE);
    return { id: row.id, offer: null, offerRefused: null };
  }
  return withOfferLock(key, async (tx) => {
    const row = await tx.queryRow<{ id: string; offer: string | null }>`
      UPDATE academy_invites SET redeemed_at = now(), redeemed_by = ${userId}
      WHERE code_hash = ${hash}
        AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at > now()
        AND (email IS NULL OR email = ${addr})
      RETURNING id, offer`;
    if (!row)
      throw coded.failedPrecondition("tenancy_invite_refused_message", INVITE_REFUSED_MESSAGE);
    // This invite was counted while open; now it is redeemed, so it is not double counted.
    const refusal = offerGrantRefusal(key, await offersHeld(tx, key), now, offers);
    if (refusal) return { id: row.id, offer: null, offerRefused: { key, reason: refusal } };
    await recordGrant(tx, { key, by: userId, inviteId: row.id });
    return { id: row.id, offer: key, offerRefused: null };
  });
}

/**
 * Give a consumed code back (founding failed before an academy existed), with its grant. For an
 * offer invite both happen in one transaction under the offer's lock (L13 review), so the place is
 * counted throughout: first as the grant, then as the open invite again.
 */
export async function releaseAcademyInvite(id: string): Promise<void> {
  const inv = await db.queryRow<{ offer: string | null }>`
    SELECT offer FROM academy_invites WHERE id = ${id}`;
  if (!inv?.offer) {
    await db.exec`UPDATE academy_invites SET redeemed_at = NULL, redeemed_by = NULL WHERE id = ${id}`;
    return;
  }
  await withOfferLock(inv.offer, async (tx) => {
    await tx.exec`
      DELETE FROM founding_offer_grants WHERE invite_id = ${id} AND tenant_id IS NULL`;
    await tx.exec`
      UPDATE academy_invites SET redeemed_at = NULL, redeemed_by = NULL WHERE id = ${id}`;
  });
}

export interface AcademyInviteWire {
  id: string;
  /** Bound address, or null for "anyone with the code". */
  email: string | null;
  note: string;
  /** The founding offer the invite carries (L13), or null. */
  offer: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  status: "open" | "redeemed" | "revoked" | "expired";
}

interface InviteRow {
  id: string;
  email: string | null;
  note: string;
  offer: string | null;
  created_by: string;
  created_at: Date;
  expires_at: Date;
  redeemed_at: Date | null;
  revoked_at: Date | null;
}

const wire = (r: InviteRow, now = new Date()): AcademyInviteWire => ({
  id: r.id,
  email: r.email,
  note: r.note,
  offer: r.offer,
  createdBy: r.created_by,
  createdAt: new Date(r.created_at).toISOString(),
  expiresAt: new Date(r.expires_at).toISOString(),
  status: r.revoked_at
    ? "revoked"
    : r.redeemed_at
      ? "redeemed"
      : new Date(r.expires_at) <= now
        ? "expired"
        : "open",
});

interface IssueRequest {
  /** The operator (`usr_…`), set by the Support Service from its own session. */
  operatorId: string;
  email?: string | null;
  note?: string;
  ttlDays?: number;
  /** A founding offer key (`@academorix/domain` FOUNDING_OFFERS), or null / absent for none. */
  offer?: string | null;
}

export const opsIssueAcademyInvite = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/academy-invites" },
  async (req: IssueRequest): Promise<{ invite: AcademyInviteWire; code: string }> =>
    guard(async () => {
      const email = req.email ? normalizeEmail(req.email) : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw coded.invalidArgument(
          "tenancy_enter_valid_email_address_or_leave",
          "enter a valid email address, or leave it empty",
        );
      const note = (req.note ?? "").trim();
      if (note.length > 200)
        throw coded.invalidArgument(
          "tenancy_keep_note_under_200_characters",
          "keep the note under 200 characters",
        );
      const offer = req.offer ?? null;
      if (offer !== null && !foundingOffer(offer, (await billingCatalogue()).foundingOffers))
        throw coded.invalidArgument("tenancy_unknown_founding_offer", "unknown founding offer");
      const days = req.ttlDays ?? INVITE_TTL_DAYS_DEFAULT;
      if (!Number.isInteger(days) || days < 1 || days > INVITE_TTL_DAYS_MAX)
        throw coded.invalidArgument(
          "tenancy_expiry_is_1_to_days",
          `expiry is 1 to ${INVITE_TTL_DAYS_MAX} days`,
        );
      // L13 review: refuse a full or closed offer before anything is created (the founder's
      // account below); the authoritative check runs again under the lock with the insert.
      if (offer) await withOfferLock(offer, (tx) => assertGrantable(tx, offer, offerNow()));
      // Invite-only sign-up: an invited founder has no other way to get an account, so one is
      // created for the bound address (passwordless, unverified, no email of its own: they sign
      // in with a magic link, which verifies it). An existing account is reused silently.
      if (email) {
        const local = email.split("@")[0] || email;
        await identity.createUser({
          email,
          name: local,
          password: null,
          givenName: local,
          familyName: "",
          verified: false,
          sendVerification: false,
        });
      }
      const code = randomBytes(24).toString("base64url");
      // An offer invite keeps its normal expiry (L13 re-review): a founder who redeems it after the
      // offer's deadline is founded at list price with the reason audited, never refused.
      const expires = new Date(Date.now() + days * 86_400_000);
      const id = uuidv7();
      const codeHash = hashCode(code);
      // L13 review (finding 2): an offer invite takes a place under the cap at once, checked and
      // written under the offer's lock; past the deadline or at the cap it is refused in words.
      // L13 confirming read: an invite's audit names the offer key only, never an amount: the
      // academy's market (book and currency) is unknown until it is founded. The founding audit
      // (signup.ts) and the operator's set (support) record the amount for the market.
      const row = offer
        ? await withOfferLock(offer, async (tx) => {
            await assertGrantable(tx, offer, offerNow());
            return tx.queryRow<InviteRow>`
              INSERT INTO academy_invites (id, code_hash, email, note, offer, created_by, expires_at)
              VALUES (${id}, ${codeHash}, ${email}, ${note}, ${offer}, ${req.operatorId}, ${expires})
              RETURNING id, email, note, offer, created_by, created_at, expires_at, redeemed_at, revoked_at`;
          })
        : await db.queryRow<InviteRow>`
            INSERT INTO academy_invites (id, code_hash, email, note, offer, created_by, expires_at)
            VALUES (${id}, ${codeHash}, ${email}, ${note}, null, ${req.operatorId}, ${expires})
            RETURNING id, email, note, offer, created_by, created_at, expires_at, redeemed_at, revoked_at`;
      return { invite: wire(row!), code };
    }),
);

export const opsListAcademyInvites = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/academy-invites/list" },
  async (): Promise<{ invites: AcademyInviteWire[] }> =>
    guard(async () => {
      const invites: AcademyInviteWire[] = [];
      for await (const r of db.query<InviteRow>`
        SELECT id, email, note, offer, created_by, created_at, expires_at, redeemed_at, revoked_at
        FROM academy_invites ORDER BY created_at DESC LIMIT 200`)
        invites.push(wire(r));
      return { invites };
    }),
);

export const opsRevokeAcademyInvite = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/academy-invites/revoke" },
  async (req: { id: string }): Promise<{ revoked: boolean; offer: string | null }> =>
    guard(async () => {
      const row = await db.queryRow<{ id: string; offer: string | null }>`
        UPDATE academy_invites SET revoked_at = now()
        WHERE id = ${req.id} AND redeemed_at IS NULL AND revoked_at IS NULL RETURNING id, offer`;
      if (!row)
        throw coded.notFound(
          "tenancy_no_open_invitation_with_that_id",
          "no open invitation with that id",
        );
      return { revoked: true, offer: row.offer ?? null };
    }),
);

/** L13: free the place of a grant no academy's plan holds (operator, by invite; see releaseOrphanGrant). */
export const opsReleaseOrphanGrant = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/ops/tenancy/academy-invites/release-offer-place",
  },
  async (req: { inviteId: string }): Promise<{ released: boolean }> =>
    guard(async () => {
      if (!/^[0-9a-f-]{36}$/i.test(req.inviteId))
        throw coded.invalidArgument("tenancy_not_invite_id", "not an invite id");
      return { released: await releaseOrphanGrant(req.inviteId) };
    }),
);
