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
  /** user | agent | service | system | job; old events carry none and read as "user". */
  kind?: string;
  /** For an agent: the assistant tool that made the call. */
  tool?: string | null;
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
  ipHash: string | null;
  uaHash: string | null;
  occurredAt: string;
  retention: string;
  retainUntil: string;
  contentDigest: string;
  prevHash: string;
  hash: string;
}

export interface AuditChainStatusWire {
  ok: boolean;
  count: number;
  headSeq: number | null;
  headHash: string | null;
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
