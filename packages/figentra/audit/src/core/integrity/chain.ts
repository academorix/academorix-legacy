/**
 * The per-tenant hash chain. `hash = sha256(prevHash ‖ canonical(header))`, the
 * header including `contentDigest`. Changing, inserting, deleting or reordering
 * any event breaks every hash after it; `verifyChain()` names the first break.
 */
import { AUDIT_ACTIONS } from "../log/actions";
import { toAuditValue } from "./diff";
import { AUDIT_ID_PREFIX, type AuditDraft, type AuditEvent } from "../log/event";
import { retainUntil } from "../log/retention";
import { sha256Hex } from "./sha256";

export const GENESIS_HASH = "0".repeat(64);

/** Deterministic JSON: sorted keys, no undefined, no whitespace. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(toAuditValue(value) ?? null);
}

export function contentDigest(e: Pick<AuditDraft, "changes" | "reason">): string {
  return sha256Hex(canonicalJson({ changes: e.changes, reason: e.reason }));
}

type Header = Omit<AuditEvent, "changes" | "reason" | "hash">;

function header(e: AuditEvent): Header {
  const { changes: _c, reason: _r, hash: _h, ...rest } = e;
  return rest;
}

export function computeHash(e: AuditEvent): string {
  return sha256Hex(`${e.prevHash}\n${canonicalJson(header(e))}`);
}

export interface ChainHead {
  seq: number;
  hash: string;
}

/** Turn a draft into the next link of the chain. */
export function sealEvent(
  draft: AuditDraft,
  prev: ChainHead | null,
  opts: { id?: string; extraRetentionYears?: number } = {},
): AuditEvent {
  const seq = (prev?.seq ?? 0) + 1;
  const retention = AUDIT_ACTIONS[draft.action].retention;
  const event: AuditEvent = {
    ...draft,
    changes: draft.changes.map((c) => ({ ...c })),
    id: opts.id ?? `${AUDIT_ID_PREFIX}_${seq.toString(36).padStart(6, "0")}`,
    seq,
    retention,
    retainUntil: retainUntil(draft.occurredAt, retention, opts.extraRetentionYears),
    contentDigest: contentDigest(draft),
    prevHash: prev?.hash ?? GENESIS_HASH,
    hash: "",
  };
  event.hash = computeHash(event);
  return event;
}

export type ChainBreak =
  | "sequence_gap"
  | "prev_hash_mismatch"
  | "hash_mismatch"
  | "content_mismatch";

export type ChainVerification =
  | { ok: true; count: number; head: ChainHead | null; contentChecked: number }
  | { ok: false; count: number; brokenAt: number; eventId: string; reason: ChainBreak };

export interface VerifyOptions {
  /** Hash the first event must link to — `GENESIS_HASH`, or the last purged event's hash. */
  anchor?: string;
  /** Events whose diff/reason were redacted: links are checked, content is not. */
  isRedacted?: (e: AuditEvent) => boolean;
  /**
   * Events whose header was redacted (a masked medical label, ACA-4003): their own hash is not
   * recomputed, but the next event must still link to it, so a removed or reordered event is
   * caught. The server verifies the unredacted chain.
   */
  isHeaderRedacted?: (e: AuditEvent) => boolean;
}

/**
 * Verify a contiguous run of events (ascending `seq`). Content digests are
 * recomputed for every event that isn't redacted, so an edited diff is caught
 * even when the header was left alone.
 */
export function verifyChain(
  events: readonly AuditEvent[],
  opts: VerifyOptions = {},
): ChainVerification {
  let prevHash = opts.anchor ?? GENESIS_HASH;
  let prevSeq: number | null = null;
  let contentChecked = 0;
  for (const [i, e] of events.entries()) {
    const fail = (reason: ChainBreak): ChainVerification => ({
      ok: false,
      count: i,
      brokenAt: e.seq,
      eventId: e.id,
      reason,
    });
    if (prevSeq !== null && e.seq !== prevSeq + 1) return fail("sequence_gap");
    if (e.prevHash !== prevHash) return fail("prev_hash_mismatch");
    if (!opts.isHeaderRedacted?.(e) && computeHash(e) !== e.hash) return fail("hash_mismatch");
    if (!opts.isRedacted?.(e)) {
      if (contentDigest(e) !== e.contentDigest) return fail("content_mismatch");
      contentChecked++;
    }
    prevHash = e.hash;
    prevSeq = e.seq;
  }
  const last = events.at(-1);
  return {
    ok: true,
    count: events.length,
    head: last ? { seq: last.seq, hash: last.hash } : null,
    contentChecked,
  };
}

export const CHAIN_BREAK_LABELS: Record<ChainBreak, string> = {
  sequence_gap: "An event is missing from the sequence",
  prev_hash_mismatch: "An event does not link to the one before it",
  hash_mismatch: "An event's recorded details were changed",
  content_mismatch: "An event's field changes or reason were changed",
};
