/**
 * An in-memory, append-only audit log for one tenant: the reference behaviour
 * the Encore `audit` service's table (RLS + FORCE, INSERT-only grant) mirrors.
 * The fixture adapter and tests use it directly.
 */
import {
  sealEvent,
  verifyChain,
  type ChainHead,
  type ChainVerification,
  type VerifyOptions,
} from "../integrity/chain";
import type { AuditDraft, AuditEvent } from "./event";
import { queryAudit, type AuditPage, type AuditQuery } from "./query";

export interface AuditLog {
  append(draft: AuditDraft): AuditEvent;
  /** Ascending by `seq`. Treat as read-only. */
  all(): readonly AuditEvent[];
  head(): ChainHead | null;
  query(q?: AuditQuery): AuditPage<AuditEvent>;
  verify(opts?: VerifyOptions): ChainVerification;
}

export function createAuditLog(seed: readonly AuditEvent[] = []): AuditLog {
  const events: AuditEvent[] = [...seed].sort((a, b) => a.seq - b.seq);
  const head = (): ChainHead | null => {
    const last = events.at(-1);
    return last ? { seq: last.seq, hash: last.hash } : null;
  };
  return {
    append(draft) {
      const e = sealEvent(draft, head());
      events.push(e);
      return e;
    },
    all: () => events,
    head,
    query: (q) => queryAudit(events, q),
    verify: (opts) => verifyChain(events, opts),
  };
}
