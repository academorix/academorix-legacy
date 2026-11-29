import { randomUUID } from "node:crypto";

import type { EntityManager } from "@mikro-orm/postgresql";

import {
  CONTACT_CODE_RETRY_SECONDS,
  CONTACT_CODE_TTL_MS,
  HANDSHAKE_TTL_MS,
  MAX_ATTEMPTS,
  contactCodeHashOf,
  handshakeCodeFor,
  handshakeCodeMatches,
  newContactCode,
  newNonce,
  newPublicToken,
  normaliseCode,
  sameSecret,
  tokenHashOf,
  windowBounds,
  windowOf,
  type ContactLanguage,
  type HandshakePhase,
  type RepresentativeRole,
} from "./rules";

/*
 * The handshake's reads and writes. Every function takes the EntityManager of a `withGlobal`
 * transaction, the key (secret.ts in production, a test key in tests) and the moment, so nothing here
 * reads a clock or a secret by itself. Each statement is filtered on what the caller is: the
 * inspector's authority and user, the academy member's active academy, or a token's SHA-256. A wrong
 * try is COUNTED, so these functions answer a refusal as a value instead of throwing (a throw would
 * roll the count back); the endpoint throws after the transaction has committed.
 */

type Em = EntityManager;

export interface Representative {
  role: RepresentativeRole;
  displayName: string;
}

export interface HandshakeCode {
  code: string;
  validFrom: string;
  validUntil: string;
}

export interface BegunHandshake {
  handshakeId: string;
  phase: HandshakePhase;
  /** The code for each five-minute window the handshake lives in, so the phone keeps showing one offline. */
  codes: HandshakeCode[];
  expiresAt: string;
  /** Opens the public page for an academy off Academorix. Shown once; only its SHA-256 is kept. */
  publicToken: string;
}

/** The confirming person's presence proof as the inspector and the academy see it: a yes / no and a time. */
export interface PresenceView {
  method: "device" | "manual";
  verified: boolean;
  at: string;
}

/** The proof as the workforce contract spent it; the ids stay in this table, never on the wire. */
export interface SpentPresence extends PresenceView {
  proofId: string;
  deviceId: string | null;
}

/** Why the workforce contract did not spend the proof (its refusal, or the academy's workforce module is off). */
export type PresenceRefusalReason =
  | "not_found"
  | "used"
  | "wrong_purpose"
  | "stale"
  | "not_verified"
  | "manual_not_accepted"
  | "module_off";

/**
 * Spends the confirming person's presence proof for the matched handshake (ACA-1975). The endpoint passes the
 * workforce contract's `usePresenceProof`; tests pass a fake. Called only once the code matched an open handshake.
 */
export type SpendPresence = (
  handshakeId: string,
) => Promise<{ ok: true; proof: SpentPresence } | { ok: false; reason: PresenceRefusalReason }>;

export interface Confirmation {
  handshakeId: string;
  phase: HandshakePhase;
  confirmedAt: string;
  representative: Representative;
  presence?: PresenceView;
}

export type HandshakeState = "open" | "confirmed" | "locked" | "cancelled" | "expired";

export interface HandshakeStatus {
  handshakeId: string;
  inspectionId: string;
  phase: HandshakePhase;
  state: HandshakeState;
  expiresAt: string;
  attemptsLeft: number;
  confirmedAt?: string;
  confirmedVia?: "academy_app" | "licence_contact";
  representative?: Representative;
  presence?: PresenceView;
}

/**
 * A refusal the endpoint turns into one error: every failure of a code reads the same. `presence_refused`: the
 * code was right but the presence proof sent with it was not spent; no try is counted and nothing changes.
 */
export type Refusal =
  | { refused: "code_invalid" }
  | { refused: "locked" }
  | { refused: "already_confirmed" }
  | { refused: "presence_refused"; reason: PresenceRefusalReason };

interface HandshakeDbRow {
  id: string;
  authority_id: string;
  inspector_id: string;
  inspection_id: string;
  phase: HandshakePhase;
  academy_ref: string;
  academy_tenant_id: string | null;
  nonce: string;
  state: "open" | "confirmed" | "locked" | "cancelled";
  failed_attempts: number;
  expires_at: Date | string;
  confirmed_at: Date | string | null;
  confirmed_by: string | null;
  confirmed_via: "academy_app" | "licence_contact" | null;
  representative_role: RepresentativeRole | null;
  representative_name: string | null;
  token_used_at: Date | string | null;
  presence_method: "device" | "manual" | null;
  presence_verified: boolean | null;
  presence_at: Date | string | null;
}

const iso = (v: Date | string): string => new Date(v).toISOString();
const ms = (v: Date | string): number => new Date(v).getTime();

const COLUMNS = `id, authority_id, inspector_id, inspection_id, phase, academy_ref, academy_tenant_id, nonce,
  state, failed_attempts, expires_at, confirmed_at, confirmed_by, confirmed_via, representative_role,
  representative_name, token_used_at, presence_method, presence_verified, presence_at`;

const seedOf = (r: HandshakeDbRow) => ({
  handshakeId: r.id,
  inspectionId: r.inspection_id,
  nonce: r.nonce,
});

function representativeOf(r: HandshakeDbRow): Representative | undefined {
  return r.representative_role && r.representative_name
    ? { role: r.representative_role, displayName: r.representative_name }
    : undefined;
}

function presenceOf(r: HandshakeDbRow): PresenceView | undefined {
  return r.presence_method && r.presence_at && r.presence_verified !== null
    ? { method: r.presence_method, verified: r.presence_verified, at: iso(r.presence_at) }
    : undefined;
}

function confirmationOf(r: HandshakeDbRow): Confirmation {
  const presence = presenceOf(r);
  return {
    handshakeId: r.id,
    phase: r.phase,
    confirmedAt: iso(r.confirmed_at!),
    representative: representativeOf(r)!,
    ...(presence ? { presence } : {}),
  };
}

/** The codes of every window from now to the handshake's end. */
function codesFor(key: Buffer, r: HandshakeDbRow, nowMs: number): HandshakeCode[] {
  const out: HandshakeCode[] = [];
  for (let w = windowOf(nowMs); w <= windowOf(ms(r.expires_at)); w += 1)
    out.push({ code: handshakeCodeFor(key, seedOf(r), w), ...windowBounds(w) });
  return out;
}

/** Records a wrong try on these handshakes; the ones that reach the limit lock. Answers whether all locked. */
async function countWrongTry(em: Em, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const rows = await em.execute<{ state: string }[]>(
    `UPDATE inspection_handshakes
        SET failed_attempts = failed_attempts + 1,
            state = CASE WHEN failed_attempts + 1 >= ? THEN 'locked' ELSE state END
      WHERE id IN (${ids.map(() => "?::uuid").join(", ")}) AND state = 'open'
      RETURNING state`,
    [MAX_ATTEMPTS, ...ids],
  );
  return rows.length > 0 && rows.every((r) => r.state === "locked");
}

// --- the inspector's side -----------------------------------------------------------------------

export interface BeginInput {
  authorityId: string;
  inspectorId: string;
  inspectionId: string;
  phase: HandshakePhase;
  academyRef: string;
  /** The academy's tenant uuid when it is on Academorix, else null. */
  academyTenantUuid: string | null;
}

/**
 * Begins a handshake: a new nonce, a new public token, ten minutes. An open handshake for the same
 * inspection and phase is cancelled first, so only the newest code works.
 */
export async function beginHandshake(
  em: Em,
  key: Buffer,
  nowMs: number,
  input: BeginInput,
): Promise<BegunHandshake> {
  await em.execute(
    `UPDATE inspection_handshakes SET state = 'cancelled'
      WHERE authority_id = ? AND inspection_id = ? AND phase = ? AND state = 'open'`,
    [input.authorityId, input.inspectionId, input.phase],
  );
  const id = randomUUID();
  const token = newPublicToken();
  const expires = new Date(nowMs + HANDSHAKE_TTL_MS);
  const rows = await em.execute<HandshakeDbRow[]>(
    `INSERT INTO inspection_handshakes
       (id, authority_id, inspector_id, inspection_id, phase, academy_ref, academy_tenant_id, nonce,
        token_hash, state, failed_attempts, created_at, expires_at)
     VALUES (?::uuid, ?, ?, ?, ?, ?, ?::uuid, ?, ?, 'open', 0, ?, ?)
     RETURNING ${COLUMNS}`,
    [
      id,
      input.authorityId,
      input.inspectorId,
      input.inspectionId,
      input.phase,
      input.academyRef,
      input.academyTenantUuid,
      newNonce(),
      tokenHashOf(token),
      new Date(nowMs),
      expires,
    ],
  );
  const r = rows[0]!;
  return {
    handshakeId: r.id,
    phase: r.phase,
    codes: codesFor(key, r, nowMs),
    expiresAt: expires.toISOString(),
    publicToken: token,
  };
}

/** The handshake as its inspector sees it; null for anyone else's (the endpoint answers `not_found`). */
export async function handshakeStatus(
  em: Em,
  nowMs: number,
  who: { authorityId: string; inspectorId: string },
  handshakeId: string,
): Promise<HandshakeStatus | null> {
  const rows = await em.execute<HandshakeDbRow[]>(
    `SELECT ${COLUMNS} FROM inspection_handshakes
      WHERE id = ?::uuid AND authority_id = ? AND inspector_id = ?`,
    [handshakeId, who.authorityId, who.inspectorId],
  );
  const r = rows[0];
  if (!r) return null;
  const expired = r.state === "open" && ms(r.expires_at) <= nowMs;
  const representative = representativeOf(r);
  const presence = presenceOf(r);
  return {
    handshakeId: r.id,
    inspectionId: r.inspection_id,
    phase: r.phase,
    state: expired ? "expired" : r.state,
    expiresAt: iso(r.expires_at),
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - r.failed_attempts),
    ...(r.confirmed_at ? { confirmedAt: iso(r.confirmed_at) } : {}),
    ...(r.confirmed_via ? { confirmedVia: r.confirmed_via } : {}),
    ...(representative ? { representative } : {}),
    ...(presence ? { presence } : {}),
  };
}

// --- the academy's own app ---------------------------------------------------------------------

export interface ConfirmInAppInput {
  /** The caller's ACTIVE academy (from the session), as a uuid. */
  academyTenantUuid: string;
  userId: string;
  code: string;
  representative: Representative;
  /** Spends the person's presence proof once the code matched (ACA-1975); omitted: confirmed without one. */
  spendPresence?: SpendPresence;
}

/**
 * The academy's person confirms the code shown on the inspector's phone. Only handshakes naming the
 * caller's own academy are looked at, so another academy's code never matches (wrong academy =
 * `code_invalid`, the same answer as a wrong code). A wrong code counts against every open handshake
 * of the academy; five lock them. The same person sending the same code again (a retry) gets the same
 * confirmation; anyone else gets `already_confirmed`.
 *
 * Presence (ACA-1975): with `spendPresence`, the proof is spent only after the code matched an OPEN handshake,
 * while its row is locked, so a wrong code never spends a proof and a refused proof confirms nothing (and
 * counts no try: the code was right). The handshake keeps the proof's id, method, yes / no, device id and time.
 * A retry of a confirmed handshake spends nothing.
 */
export async function confirmInApp(
  em: Em,
  key: Buffer,
  nowMs: number,
  input: ConfirmInAppInput,
): Promise<Confirmation | Refusal> {
  const rows = await em.execute<HandshakeDbRow[]>(
    `SELECT ${COLUMNS} FROM inspection_handshakes
      WHERE academy_tenant_id = ?::uuid AND expires_at > ?
        AND (state = 'open' OR (state = 'confirmed' AND confirmed_via = 'academy_app'))
      ORDER BY created_at
      FOR UPDATE`,
    [input.academyTenantUuid, new Date(nowMs)],
  );
  const typed = normaliseCode(input.code);
  // Every candidate is checked, match or not, so the time taken does not say which one matched.
  const matches = rows.filter((r) => handshakeCodeMatches(key, seedOf(r), typed, nowMs));
  const open = rows.filter((r) => r.state === "open");
  const hit = matches[0];
  if (!hit) {
    const allLocked = await countWrongTry(
      em,
      open.map((r) => r.id),
    );
    return allLocked ? { refused: "locked" } : { refused: "code_invalid" };
  }
  if (hit.state === "confirmed")
    return hit.confirmed_by === input.userId
      ? confirmationOf(hit)
      : { refused: "already_confirmed" };
  let presence: SpentPresence | null = null;
  if (input.spendPresence) {
    const spent = await input.spendPresence(hit.id);
    if (!spent.ok) return { refused: "presence_refused", reason: spent.reason };
    presence = spent.proof;
  }
  const updated = await em.execute<HandshakeDbRow[]>(
    `UPDATE inspection_handshakes
        SET state = 'confirmed', confirmed_at = ?, confirmed_by = ?, confirmed_via = 'academy_app',
            representative_role = ?, representative_name = ?,
            presence_proof_id = ?, presence_method = ?, presence_verified = ?, presence_device_id = ?,
            presence_at = ?
      WHERE id = ?::uuid AND state = 'open'
      RETURNING ${COLUMNS}`,
    [
      new Date(nowMs),
      input.userId,
      input.representative.role,
      input.representative.displayName,
      presence?.proofId ?? null,
      presence?.method ?? null,
      presence ? presence.verified : null,
      presence?.deviceId ?? null,
      presence ? new Date(presence.at) : null,
      hit.id,
    ],
  );
  return confirmationOf(updated[0]!);
}

// --- the public page (an academy off Academorix) -------------------------------------------------

export interface ContactCodeToSend {
  handshakeId: string;
  /** The code's row id: the mail's idempotency key, never the code. */
  codeId: string;
  email: string;
  language: ContactLanguage;
  code: string;
}

/**
 * Makes a one-time code for the contact on the licence of the token's academy. Answers what to send,
 * or null when nothing is sent (an unknown, used, expired or locked token, no contact on the licence,
 * or a code sent less than a minute ago); the page gets the same answer either way. A new code
 * retires the earlier ones.
 */
export async function issueContactCode(
  em: Em,
  key: Buffer,
  nowMs: number,
  token: string,
): Promise<ContactCodeToSend | null> {
  const rows = await em.execute<HandshakeDbRow[]>(
    `SELECT ${COLUMNS} FROM inspection_handshakes
      WHERE token_hash = ? AND state = 'open' AND token_used_at IS NULL AND expires_at > ?
      FOR UPDATE`,
    [tokenHashOf(token), new Date(nowMs)],
  );
  const h = rows[0];
  if (!h) return null;
  const contacts = await em.execute<{ email: string; language: ContactLanguage }[]>(
    `SELECT email, language FROM licence_contacts WHERE authority_id = ? AND academy_ref = ?`,
    [h.authority_id, h.academy_ref],
  );
  const contact = contacts[0];
  if (!contact) return null;
  const recent = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM handshake_contact_codes
      WHERE handshake_id = ?::uuid AND created_at > ?`,
    [h.id, new Date(nowMs - CONTACT_CODE_RETRY_SECONDS * 1000)],
  );
  if ((recent[0]?.n ?? 0) > 0) return null;
  await em.execute(
    `UPDATE handshake_contact_codes SET used_at = ? WHERE handshake_id = ?::uuid AND used_at IS NULL`,
    [new Date(nowMs), h.id],
  );
  const code = newContactCode();
  const codeId = randomUUID();
  await em.execute(
    `INSERT INTO handshake_contact_codes (id, handshake_id, code_hash, created_at, expires_at)
     VALUES (?::uuid, ?::uuid, ?, ?, ?)`,
    [
      codeId,
      h.id,
      contactCodeHashOf(key, h.id, code),
      new Date(nowMs),
      new Date(Math.min(nowMs + CONTACT_CODE_TTL_MS, ms(h.expires_at))),
    ],
  );
  return { handshakeId: h.id, codeId, email: contact.email, language: contact.language, code };
}

export interface CompletePublicInput {
  token: string;
  code: string;
  representative: Representative;
}

/**
 * Confirms on the public page with the licence contact's code. The token is spent on success (single
 * use); every failure is `code_invalid`, and the fifth wrong try locks the handshake (`locked`).
 */
export async function completePublic(
  em: Em,
  key: Buffer,
  nowMs: number,
  input: CompletePublicInput,
): Promise<Confirmation | Refusal> {
  const rows = await em.execute<HandshakeDbRow[]>(
    `SELECT ${COLUMNS} FROM inspection_handshakes WHERE token_hash = ? FOR UPDATE`,
    [tokenHashOf(input.token)],
  );
  const h = rows[0];
  if (!h || h.token_used_at || ms(h.expires_at) <= nowMs) return { refused: "code_invalid" };
  if (h.state === "locked") return { refused: "locked" };
  if (h.state !== "open") return { refused: "code_invalid" };
  const codes = await em.execute<{ id: string; code_hash: string }[]>(
    `SELECT id, code_hash FROM handshake_contact_codes
      WHERE handshake_id = ?::uuid AND used_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1`,
    [h.id, new Date(nowMs)],
  );
  const live = codes[0];
  const typed = normaliseCode(input.code);
  const good =
    live !== undefined &&
    /^\d{6}$/.test(typed) &&
    sameSecret(live.code_hash, contactCodeHashOf(key, h.id, typed));
  if (!good) {
    const locked = await countWrongTry(em, [h.id]);
    return locked ? { refused: "locked" } : { refused: "code_invalid" };
  }
  await em.execute(`UPDATE handshake_contact_codes SET used_at = ? WHERE id = ?::uuid`, [
    new Date(nowMs),
    live.id,
  ]);
  const updated = await em.execute<HandshakeDbRow[]>(
    `UPDATE inspection_handshakes
        SET state = 'confirmed', confirmed_at = ?, confirmed_via = 'licence_contact', token_used_at = ?,
            representative_role = ?, representative_name = ?
      WHERE id = ?::uuid AND state = 'open'
      RETURNING ${COLUMNS}`,
    [
      new Date(nowMs),
      new Date(nowMs),
      input.representative.role,
      input.representative.displayName,
      h.id,
    ],
  );
  return confirmationOf(updated[0]!);
}

// --- the licence register's contact ------------------------------------------------------------

export interface LicenceContactView {
  academyRef: string;
  /** Masked for officials (`a•••@example.org`). */
  email: string;
  language: ContactLanguage;
  updatedAt: string;
}

export async function saveLicenceContact(
  em: Em,
  nowMs: number,
  input: {
    authorityId: string;
    academyRef: string;
    email: string;
    language: ContactLanguage;
    updatedBy: string;
  },
): Promise<{ email: string; language: ContactLanguage; updatedAt: string }> {
  await em.execute(
    `INSERT INTO licence_contacts (authority_id, academy_ref, email, language, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (authority_id, academy_ref)
     DO UPDATE SET email = EXCLUDED.email, language = EXCLUDED.language,
                   updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
    [
      input.authorityId,
      input.academyRef,
      input.email,
      input.language,
      input.updatedBy,
      new Date(nowMs),
    ],
  );
  return { email: input.email, language: input.language, updatedAt: new Date(nowMs).toISOString() };
}

export async function readLicenceContact(
  em: Em,
  authorityId: string,
  academyRef: string,
): Promise<{ email: string; language: ContactLanguage; updatedAt: string } | null> {
  const rows = await em.execute<{ email: string; language: ContactLanguage; updated_at: Date }[]>(
    `SELECT email, language, updated_at FROM licence_contacts WHERE authority_id = ? AND academy_ref = ?`,
    [authorityId, academyRef],
  );
  const r = rows[0];
  return r ? { email: r.email, language: r.language, updatedAt: iso(r.updated_at) } : null;
}
