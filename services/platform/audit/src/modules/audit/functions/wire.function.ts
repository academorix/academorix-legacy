/*
 * Wire shapes for the audit API. They mirror @academorix/api's `AuditLogPage`,
 * `RecordHistory` and `AuditChainStatus` field for field, with the catalog's literal unions
 * widened to strings (Encore parses these types; the client narrows them again).
 */

export interface AuditActorWire {
  userId: string | null;
  personId: string | null;
  name: string;
  role: string;
  onBehalfOf?: { userId: string; name: string } | null;
}

export interface AuditTargetWire {
  type: string;
  id: string;
  label: string | null;
  athleteId?: string | null;
  eventId?: string | null;
  parent?: { type: string; id: string } | null;
}

export interface FieldChangeViewWire {
  field: string;
  before?: unknown;
  after?: unknown;
  class: string;
  masked: boolean;
}

export interface AuditEventViewWire {
  id: string;
  seq: number;
  tenantId: string;
  scopePath: string;
  actor: AuditActorWire;
  action: string;
  target: AuditTargetWire;
  changes: FieldChangeViewWire[];
  reason: string | null;
  reasonMasked: boolean;
  redacted: boolean;
  revealable: string | null;
  requestId: string;
  idempotencyKey: string | null;
  occurredAt: string;
  retention: string;
  retainUntil: string;
  // ACA-4009: no `hash`, `prevHash` or `contentDigest`. Each is a hash over what a redacted view
  // withholds (and an unredacted neighbour's `prevHash` is a redacted event's `hash`); the chain is
  // verified on the server (`chain`, `POST /audit/verify`). Wave h3: no `ipHash` / `uaHash` either
  // (the stored event keeps them for abuse checks; on the wire they link one device's events).
}

/**
 * The chain as a reader sees it: ok or broken, and the event count (ACA-4009: no head hash, not even
 * a prefix; the server verifies the chain over the stored events).
 */
export interface AuditChainStatusWire {
  ok: boolean;
  count: number;
  headSeq: number | null;
  checkedAt: string;
  broken: { seq: number; eventId: string; reason: string } | null;
}

export interface AuditRevealGrantWire {
  pii: boolean;
  special: boolean;
}

export interface AuditLogPageWire {
  items: AuditEventViewWire[];
  nextCursor: string | null;
  chain: AuditChainStatusWire;
  canReveal: AuditRevealGrantWire;
  actors: { userId: string; name: string }[];
  scopes: { path: string; label: string }[];
}

/** The log page's KPI group: counts over the caller's granted scopes, newest 24 h / 7 days. */
export interface AuditSummaryWire {
  events24h: number;
  events7d: number;
  security7d: number;
  sensitiveReads7d: number;
  actors7d: number;
}

export interface RecordHistoryWire {
  targetType: string;
  targetId: string;
  items: AuditEventViewWire[];
  canReveal: AuditRevealGrantWire;
  chain: AuditChainStatusWire;
}

/**
 * One row of the AI activity view (ACA-2745): ids, words and counts only. Mirrors
 * `@academorix/api`'s `AiActivityItem` with its literal unions widened to strings.
 */
export interface AiActivityItemWire {
  id: string;
  seq: number;
  occurredAt: string;
  kind: string;
  action: string;
  label: string;
  person: { userId: string | null; name: string | null };
  by: { kind: string; name: string };
  client: { id: string; name: string } | null;
  channel: string | null;
  tool: string | null;
  code: string | null;
  subject: { type: string; id: string } | null;
  counts: { field: string; value: number }[];
  scopes: string[];
  fields: string[];
  redacted: boolean;
}

/** A page of the academy's AI activity, with the filter options in the reader's scopes. */
export interface AiActivityPageWire {
  /** `ai.policies` is on for this academy (otherwise the page is empty). */
  enabled: boolean;
  items: AiActivityItemWire[];
  nextCursor: string | null;
  people: { userId: string; name: string }[];
  clients: { id: string; name: string }[];
  /** The reader holds `audit.reveal_special` (special-category words are shown). */
  canRevealSpecial: boolean;
}

/** A page of the caller's own AI activity (Connected apps). */
export interface MyAiActivityPageWire {
  enabled: boolean;
  items: AiActivityItemWire[];
  nextCursor: string | null;
}

/** The AI activity export: CSV text with its file name, the row count and whether it was cut. */
export interface AiActivityExportWire {
  filename: string;
  contentType: string;
  csv: string;
  rows: number;
  truncated: boolean;
}
