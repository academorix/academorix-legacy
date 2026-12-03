import { STRONG_SECOND_FACTORS } from "../../../../../../platform/service-kit/step-up-rule";

/*
 * Duplicate accounts, link and merge (ACA-2777) as pure rules: no Encore, no database, no clock of
 * its own. account-merge.ts (the person's own merge), account-merge-ops.ts (the Ops-assisted one) and
 * account-merge-store.ts (the move itself) feed them facts read on the server, never from a request.
 *
 * A person with two accounts (A, the one they keep; B, the one that closes) merges them:
 *
 *   SELF-SERVE   signed in to A with a fresh step-up, they ask (a one-time ticket, 15 minutes); then
 *                a sign-in to B in the same flow (at most 10 minutes old, with B's second step when B
 *                has one) redeems the ticket and types A's address; then A confirms with a fresh
 *                step-up and chooses which address stays primary. Proof of both, and both told.
 *   OPS-ASSISTED for someone who cannot prove one of them: an operator holding `support` asks (a
 *                reason), ANOTHER operator holding `support` approves (never the asker, never one of
 *                the two accounts), both accounts are told, and the merge runs 72 hours later unless
 *                either account (signed in) or an operator cancels it. Not approved in 7 days: lapsed.
 *
 * Refused, for both ways, with one word each and nothing else:
 *
 *   same_account       A and B are the same account;
 *   closed             either is erased, already merged, or does not exist;
 *   deletion           either asked to be deleted (mid-deletion);
 *   operator           either is on the Ops roster (or the roster can't be read) or is an Oversight
 *                      official (authority member): their accounts never merge;
 *   sso                an organization's or academy's single sign-on owns either (an SSO identity, a
 *                      SCIM group, or the address on a verified SSO domain): the identity provider is
 *                      the source of that account;
 *   recovery           either is mid-recovery: an operator recovery or factor reset open, a staff
 *                      second-step reset window open, an address change pending or inside its undo
 *                      window;
 *   national_identity  both hold a verified national identity (UAE PASS at sop2 / sop3) and they are
 *                      different people's;
 *   unverified         either address was never proved (the primary-address choice must be safe);
 *   busy               either is already in another merge that has not finished.
 *
 * What moves to A (account-merge-store.ts): memberships (combined per academy), guardian links,
 * grants and every service's own rows (the `account-merged` fan-out), passkeys, linked identities
 * (Google, Apple, UAE PASS), the password and authenticator only when A has none, sign-in history and
 * known devices. B is closed: its sessions end, it can't sign in, its address is renamed and the
 * address that is not kept becomes an alias of A for 90 days (an invite to it reaches A; nobody else
 * may sign up with it).
 *
 * What never moves (ACA-3117): an Academorix operator seat (the Ops roster). An operator is refused
 * above, but the roster is not read again when an approved assisted merge runs 72 hours later; if B
 * holds a seat by then it stays on B, closed, and is not A's (fail closed). Every merge's result and
 * the merge screens say so (`OPERATOR_SEAT_NOT_CARRIED`). Every support session of B ends with it:
 * identity refuses a session whose operator or member account is closed from the commit on
 * (auth.service.ts `supportAccessOf`), and support ends B's rows (its `account-merged` listener).
 */

/**
 * The merge result's and the merge screens' statement that an operator seat is not carried over
 * (ACA-3117, CTO triage): shown to the person merging and to the operators deciding an assisted one.
 */
export const OPERATOR_SEAT_NOT_CARRIED =
  "An Academorix operator seat is never carried over: if the merged account held one, it ends with that account, and a roster holder must add the kept account again.";

/** The ticket A asks for, and B redeems, is good for this long. */
export const MERGE_TICKET_MINUTES = 15;
/** B's sign-in that redeems the ticket must be at most this old (a sign-in in the same flow). */
export const MERGE_PROOF_SIGN_IN_MINUTES = 10;
/** The address that is not kept stays an alias of A for this long. */
export const MERGE_ALIAS_DAYS = 90;
/** An approved Ops-assisted merge waits this long, so either account can stop it. */
export const ASSISTED_MERGE_WAIT_HOURS = 72;
/** An Ops-assisted request nobody approved lapses after this long. */
export const ASSISTED_MERGE_APPROVAL_DAYS = 7;
/** The roster capability that asks for, approves, declines and cancels an assisted merge. */
export const ASSISTED_MERGE_CAPABILITY = "support";

export type MergeRefusal =
  | "same_account"
  | "closed"
  | "deletion"
  | "operator"
  | "sso"
  | "recovery"
  | "national_identity"
  | "unverified"
  | "busy";

/** What the server knows about one account, read fresh for every step. */
export interface MergeAccountFacts {
  exists: boolean;
  verified: boolean;
  erased: boolean;
  merged: boolean;
  deletionRequested: boolean;
  /** On the Ops roster; `unknown` when the roster could not be read (counts as one). */
  operator: boolean | "unknown";
  authority: boolean;
  recoveryOpen: boolean;
  ssoOwned: boolean;
  /** UAE PASS uuids verified at sop2 / sop3. */
  nationalIds: readonly string[];
  /** In another merge that has not finished. */
  openMerge: boolean;
}

export type Verdict<R> = { ok: true } | { ok: false; refusal: R };

const refuse = <R>(refusal: R): Verdict<R> => ({ ok: false, refusal });

/** Pure: the account-level refusal of one account, in the header's order, or null. */
export function accountRefusal(f: MergeAccountFacts): MergeRefusal | null {
  if (!f.exists || f.erased || f.merged) return "closed";
  if (f.deletionRequested) return "deletion";
  if (f.operator !== false || f.authority) return "operator";
  if (f.ssoOwned) return "sso";
  if (f.recoveryOpen) return "recovery";
  if (!f.verified) return "unverified";
  if (f.openMerge) return "busy";
  return null;
}

/** Pure: both hold a verified national identity and none of them is the other's. */
export function differentNationalIdentities(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  return !a.some((id) => b.includes(id));
}

/**
 * Pure: may A (kept) and B (merged) be merged? The first refusal in the header's order. `openMerge`
 * is read without the merge being checked (the caller leaves its own merge out).
 */
export function mergeEligibility(
  kept: MergeAccountFacts & { id: string },
  merged: MergeAccountFacts & { id: string },
): Verdict<MergeRefusal> {
  if (kept.id === merged.id) return refuse("same_account");
  for (const r of ["closed", "deletion", "operator", "sso", "recovery"] as const) {
    if (accountRefusal(kept) === r || accountRefusal(merged) === r) return refuse(r);
  }
  if (differentNationalIdentities(kept.nationalIds, merged.nationalIds))
    return refuse("national_identity");
  for (const r of ["unverified", "busy"] as const) {
    if (accountRefusal(kept) === r || accountRefusal(merged) === r) return refuse(r);
  }
  return { ok: true };
}

export type ProofRefusal =
  /** Not a person's own sign-in: an API key, a read-only or purpose-bound token, a support session. */
  | "not_allowed"
  /** The sign-in to B is not from this flow (older than MERGE_PROOF_SIGN_IN_MINUTES). */
  | "sign_in_again"
  /** B has a second step and this sign-in did not use it. */
  | "second_step";

export interface ProofFacts {
  method: string;
  sessionId: string | null;
  actingFor: boolean;
  readOnly: boolean;
  purpose: boolean;
  /** When B's session was created (ms), null when it can't be read. */
  sessionCreatedAt: number | null;
  /** B has an authenticator app or a passkey. */
  enrolled: boolean;
  /** The factor this session proved, if any (`totp`, `backup_code`, `passkey`, `email_code` …). */
  secondFactor: string | null;
  now: number;
}

const STRONG: readonly string[] = STRONG_SECOND_FACTORS;

/**
 * Pure: is this session of B a proof of B? A person's own session (never a key, a narrowed token or
 * a support session), signed in at most MERGE_PROOF_SIGN_IN_MINUTES ago (a minute of clock skew in
 * the future at most), with B's second step when B has one (an emailed code never counts).
 */
export function proofVerdict(f: ProofFacts): Verdict<ProofRefusal> {
  if (f.method === "api_key" || !f.sessionId || f.actingFor || f.readOnly || f.purpose)
    return refuse("not_allowed");
  if (f.sessionCreatedAt === null) return refuse("sign_in_again");
  const age = f.now - f.sessionCreatedAt;
  if (age > MERGE_PROOF_SIGN_IN_MINUTES * 60_000 || age < -60_000) return refuse("sign_in_again");
  if (f.enrolled && !(f.secondFactor !== null && STRONG.includes(f.secondFactor)))
    return refuse("second_step");
  return { ok: true };
}

/** Which address stays primary: A's own (`kept`) or B's (`merged`). */
export type KeepEmail = "kept" | "merged";

export const keepEmailOf = (v: unknown): KeepEmail | null =>
  v === "kept" || v === "merged" ? v : null;

/** Pure: the primary address after the merge and the one that becomes the alias. */
export function addressesAfter(
  keep: KeepEmail,
  keptEmail: string,
  mergedEmail: string,
): { primary: string; alias: string } {
  return keep === "kept"
    ? { primary: keptEmail, alias: mergedEmail }
    : { primary: mergedEmail, alias: keptEmail };
}

/** Pure: the address B's closed row is given, so the real one is free (never mailed). */
export const closedAddress = (mergedUserId: string): string =>
  `merged+${mergedUserId}@invalid.academorix.com`;

/** Pure: the alias's last day, MERGE_ALIAS_DAYS after the merge. */
export const aliasExpiry = (at: Date): Date =>
  new Date(at.getTime() + MERGE_ALIAS_DAYS * 86_400_000);

/**
 * Pure: the password and the authenticator follow A's: B's move only when A has none of its own
 * (the person proved B, so B's credential is theirs); otherwise B's are deleted with B's sign-ins.
 */
export function credentialPlan(
  kept: { password: boolean; totp: boolean },
  merged: { password: boolean; totp: boolean },
): { movePassword: boolean; moveTotp: boolean } {
  return {
    movePassword: merged.password && !kept.password,
    moveTotp: merged.totp && !kept.totp,
  };
}

/**
 * Pure: one academy's membership after the merge, from A's and B's. A suspension holds (an academy's
 * decision about the person stands), then active, then pending, then left. A status this rule does not
 * know is kept as A's.
 */
const STATUS_ORDER = ["suspended", "active", "pending", "left"] as const;
export function combinedStatus(kept: string, merged: string): string {
  const rank = (s: string) => {
    const i = STATUS_ORDER.findIndex((x) => x === s);
    return i === -1 ? Number.POSITIVE_INFINITY : i;
  };
  if (rank(kept) === Number.POSITIVE_INFINITY) return kept;
  return rank(merged) < rank(kept) ? merged : kept;
}

/** Pure: both accounts' personas in one academy (presentation only), once each, sorted. */
export function combinedPersonas(kept: readonly string[], merged: readonly string[]): string[] {
  return [...new Set([...kept, ...merged])].sort();
}

/** Spelled out for Encore's parser (the self-serve and the assisted states). */
export type MergeStatus =
  | "awaiting_proof"
  | "proved"
  | "pending_approval"
  | "waiting"
  | "done"
  | "declined"
  | "cancelled"
  | "lapsed";

export const MERGE_STATUSES: readonly MergeStatus[] = [
  "awaiting_proof",
  "proved",
  "pending_approval",
  "waiting",
  "done",
  "declined",
  "cancelled",
  "lapsed",
];

export const mergeStatusOf = (v: unknown): MergeStatus =>
  MERGE_STATUSES.find((s) => s === v) ?? "lapsed";

/** The states of a merge that has not finished (one per account at a time). */
export const OPEN_MERGE_STATUSES: readonly MergeStatus[] = [
  "awaiting_proof",
  "proved",
  "pending_approval",
  "waiting",
];

export const isOpenMerge = (s: MergeStatus): boolean => OPEN_MERGE_STATUSES.includes(s);

/**
 * Pure: the state as it reads now. A self-serve merge not confirmed by `expiresAt`, or an assisted
 * request not approved by `expiresAt`, has lapsed. A `waiting` merge never lapses: it runs when due.
 */
export function mergeStatusNow(m: {
  status: MergeStatus;
  expiresAt: Date | string | null;
  now: number;
}): MergeStatus {
  if (m.status === "awaiting_proof" || m.status === "proved" || m.status === "pending_approval") {
    if (m.expiresAt !== null && new Date(m.expiresAt).getTime() <= m.now) return "lapsed";
  }
  return m.status;
}

/** Pure: an approved assisted merge whose 72 hours are over. */
export const mergeDue = (m: {
  status: MergeStatus;
  dueAt: Date | string | null;
  now: number;
}): boolean => m.status === "waiting" && m.dueAt !== null && new Date(m.dueAt).getTime() <= m.now;

/** Pure: when an approved assisted merge runs. */
export const assistedDueAt = (approvedAt: Date): Date =>
  new Date(approvedAt.getTime() + ASSISTED_MERGE_WAIT_HOURS * 3_600_000);

export type AssistedDecision = "approve" | "decline" | "cancel";

export type AssistedRefusal =
  /** The operator does not hold `support` (or is not on the roster): answered as not found. */
  | "not_allowed"
  /** The operator's session has no strong second factor proved in the fresh window. */
  | "stale_factor"
  /** The operator is one of the two accounts. */
  | "self"
  /** The operator asked for it: another operator must approve or decline it. */
  | "single_approver"
  /** Already decided, done, cancelled or lapsed (or not approvable in its state). */
  | "not_pending";

/** Pure: may this operator ask for an assisted merge of these two accounts? */
export function assistedAskVerdict(input: {
  askerId: string;
  keptUserId: string;
  mergedUserId: string;
  capabilities: readonly string[];
  fresh: boolean;
}): Verdict<AssistedRefusal | "same_account"> {
  if (!input.capabilities.includes(ASSISTED_MERGE_CAPABILITY)) return refuse("not_allowed");
  if (!input.fresh) return refuse("stale_factor");
  if (input.askerId === input.keptUserId || input.askerId === input.mergedUserId)
    return refuse("self");
  if (input.keptUserId === input.mergedUserId) return refuse("same_account");
  return { ok: true };
}

/**
 * Pure: may this operator decide this request now? Approve and decline: another operator than the
 * asker, while it waits for approval. Cancel: the asker or another operator, while it waits for
 * approval or for its 72 hours. Never one of the two accounts.
 */
export function assistedDecisionVerdict(input: {
  decision: AssistedDecision;
  status: MergeStatus;
  deciderId: string;
  requestedBy: string;
  keptUserId: string;
  mergedUserId: string;
  capabilities: readonly string[];
  fresh: boolean;
}): Verdict<AssistedRefusal> {
  if (!input.capabilities.includes(ASSISTED_MERGE_CAPABILITY)) return refuse("not_allowed");
  if (!input.fresh) return refuse("stale_factor");
  if (input.deciderId === input.keptUserId || input.deciderId === input.mergedUserId)
    return refuse("self");
  if (input.decision === "cancel")
    return input.status === "pending_approval" || input.status === "waiting"
      ? { ok: true }
      : refuse("not_pending");
  if (input.status !== "pending_approval") return refuse("not_pending");
  if (input.deciderId === input.requestedBy) return refuse("single_approver");
  return { ok: true };
}

/**
 * Pure: may one of the two accounts, signed in as itself, cancel this merge? Only while it has not
 * run: a self-serve merge before A confirms, an assisted one before its 72 hours are over.
 */
export function ownCancelVerdict(input: {
  callerId: string;
  keptUserId: string;
  mergedUserId: string | null;
  status: MergeStatus;
}): Verdict<"not_found" | "not_pending"> {
  if (input.callerId !== input.keptUserId && input.callerId !== input.mergedUserId)
    return refuse("not_found");
  return isOpenMerge(input.status) ? { ok: true } : refuse("not_pending");
}
