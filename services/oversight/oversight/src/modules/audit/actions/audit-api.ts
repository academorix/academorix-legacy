import { api, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import {
  ACADEMY_REF,
  AUDIT_KINDS,
  auditPageSize,
  canReadAudit,
  decodeAuditCursor,
  encodeAuditCursor,
  likePattern,
  lineIdOf,
  type AuditKind,
  type AuditLine,
} from "../functions/audit";
import { appendAuditLine, listAuditLines, verifyAuthorityChain } from "../services/audit-store";
import { authorityIdOf, withAuthority, type Em } from "../../oversight/functions/authority-context";
import { cellInReach, type FiguresReach } from "../../oversight/functions/figures";
import { getOrm } from "../../../database/orm";
import { officialFor } from "../../oversight/functions/route-guards";

/*
 * The authority's audit log on the wire (ACA-845; ADR 0065; contract `listAuditEntries`,
 * `GET /oversight/audit/entries`). Read only: no call edits or deletes a line, and reading the log is
 * itself a line. The authority, the role and the reach come from the session, never from the request.
 * Names (an official's, an academy's) are not stored here: the line carries ids, and the caller joins
 * the names it may see.
 */

export interface AuditTextWire {
  key: string;
  /** Code-like values only: ids, days, counts, words of the catalogue. */
  params: Record<string, string | number>;
}

export interface AuditEntryWire {
  /** The line's own reference (`AUD-000123`). Latin, never mirrored. */
  id: string;
  at: string;
  actor: {
    kind: "official" | "system";
    /** The official's user id (`usr_…`); null for the system. */
    officialId: string | null;
    role: string | null;
  };
  /** One of the contract's AuditKind words. */
  kind: string;
  what: AuditTextWire;
  detail: AuditTextWire | null;
  /** `one` with the register reference, `all`, `hidden` where the academy may not be said, or null. */
  academy: { kind: "one" | "all" | "hidden"; academyRef: string | null } | null;
  /** Already masked where it must be; null when hidden or none. */
  reference: string | null;
}

export interface AuditEntriesRequest {
  /** Words of a catalogue key, a reference or an academy reference. */
  q?: Query<string>;
  kind?: Query<string>;
  /** An official's user id. */
  officialId?: Query<string>;
  /** An academy's register reference, inside the caller's reach. */
  academyId?: Query<string>;
  /** Inclusive days, YYYY-MM-DD (UTC). */
  from?: Query<string>;
  to?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export interface AuditEntriesResponse {
  items: AuditEntryWire[];
  /** Opaque. Absent on the last page. */
  nextCursor?: string;
  /** Lines the filter keeps across every page. */
  total: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const USER_ID = /^usr_[0-9A-Za-z]{1,96}$/;

export function entryOf(l: AuditLine): AuditEntryWire {
  return {
    id: lineIdOf(l.seq),
    at: l.at,
    actor:
      l.actor.kind === "official"
        ? { kind: "official", officialId: l.actor.userId, role: l.actor.role }
        : { kind: "system", officialId: null, role: null },
    kind: l.kind,
    what: { key: l.what.key, params: { ...l.what.params } },
    detail: l.detail ? { key: l.detail.key, params: { ...l.detail.params } } : null,
    academy:
      l.academy === null
        ? null
        : l.academy.kind === "one"
          ? { kind: "one", academyRef: l.academy.academyRef }
          : { kind: l.academy.kind, academyRef: null },
    reference: l.academy?.kind === "hidden" ? null : (l.reference ?? null),
  };
}

const validDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** `GET /oversight/audit/entries` — the authority's log, newest first, inside the caller's reach. */
export const listAuditEntries = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/audit/entries",
    tags: ["authority"],
  },
  async (req: AuditEntriesRequest): Promise<AuditEntriesResponse> =>
    guard(async () => {
      const a = officialFor("listAuditEntries");
      const { authority } = a;
      if (!canReadAudit(authority.role))
        throw coded.permissionDenied("missing_permission", "your role cannot read the audit log");

      const kind = req.kind?.trim() || undefined;
      if (kind !== undefined && !(AUDIT_KINDS as readonly string[]).includes(kind))
        throw coded.invalidArgument("invalid_input", "kind");
      const from = req.from?.trim() || undefined;
      const to = req.to?.trim() || undefined;
      if (from !== undefined && !validDay(from))
        throw coded.invalidArgument("invalid_input", "from");
      if (to !== undefined && !validDay(to)) throw coded.invalidArgument("invalid_input", "to");
      if (from !== undefined && to !== undefined && from > to)
        throw coded.invalidArgument("invalid_input", "to");
      const q = req.q?.trim().slice(0, 100) || undefined;
      let beforeSeq: number | undefined;
      if (req.cursor) {
        const seq = decodeAuditCursor(req.cursor);
        if (seq === null) throw coded.invalidArgument("invalid_cursor", "invalid cursor");
        beforeSeq = seq;
      }
      // An official or an academy the caller may not name answers not_found, like one that does not exist.
      const officialId = req.officialId?.trim() || undefined;
      if (officialId !== undefined && !USER_ID.test(officialId))
        throw coded.notFound("oversight_not_found", "not found");
      const academyRef = req.academyId?.trim() || undefined;
      if (academyRef !== undefined && !ACADEMY_REF.test(academyRef))
        throw coded.notFound("oversight_not_found", "not found");

      const reach: FiguresReach = {
        allReach: authority.allReach,
        officeIDs: authority.officeIDs,
        areaIDs: authority.areaIDs,
        sports: authority.sports,
      };
      const limit = auditPageSize(req.limit);

      return withAuthority(await getOrm(), authority.authorityID, async (em) => {
        const inReach = await academiesInReach(em, reach);
        if (academyRef !== undefined && inReach !== null && !inReach.includes(academyRef))
          throw coded.notFound("oversight_not_found", "not found");
        const page = await listAuditLines(em, {
          kind: kind as AuditKind | undefined,
          actorUserId: officialId,
          academyRef,
          from,
          to,
          qPattern: q ? likePattern(q) : undefined,
          academiesInReach: inReach,
          beforeSeq,
          limit,
        });
        // Reading the log is a line of the log (ADR 0065 point 3): which filters, never their values.
        await appendAuditLine(em, authority.authorityID, {
          actor: { kind: "official", userId: a.userID, role: authority.role },
          kind: "read",
          what: {
            key: "oversight.audit.text.read_audit_log",
            params: {
              filtered: [kind, officialId, academyRef, from, to, q].some((v) => v !== undefined)
                ? "yes"
                : "no",
            },
          },
          academy: null,
        });
        const last = page.lines[page.lines.length - 1];
        return {
          items: page.lines.map(entryOf),
          total: page.total,
          ...(page.more && last ? { nextCursor: encodeAuditCursor(last.seq) } : {}),
        };
      });
    }),
);

/**
 * The register references inside the reach, or null when the caller sees every academy (the whole
 * jurisdiction and every sport). An academy no longer on the register is outside a limited reach.
 */
async function academiesInReach(em: Em, reach: FiguresReach): Promise<string[] | null> {
  if (reach.allReach && reach.sports === null) return null;
  const rows = await em.execute<
    { academy_ref: string; office_ids: string[]; area_paths: string[]; sports: string[] }[]
  >(`SELECT academy_ref, office_ids, area_paths, sports FROM academy_register`);
  return rows
    .filter((r) =>
      cellInReach({ officeIds: r.office_ids, areaPaths: r.area_paths, sports: r.sports }, reach),
    )
    .map((r) => r.academy_ref);
}

export interface VerifyAuditRequest {
  authorityId: string;
}

export interface VerifyAuditResponse {
  ok: boolean;
  /** Lines checked before the first break, or all of them. */
  lines: number;
  /** The first broken line's sequence number and why; null when the chain holds. */
  firstBreak: { seq: number; reason: string } | null;
}

/**
 * Internal: walk one authority's chain and name the first break (an operator check and the later
 * nightly verification job). Logs the authority id and counts only.
 */
export const verifyAuthorityAudit = api(
  { expose: false, method: "POST", path: "/internal/oversight/audit/verify" },
  async (req: VerifyAuditRequest): Promise<VerifyAuditResponse> =>
    guard(async () => {
      const authorityId = authorityIdOf(req.authorityId);
      const r = await verifyAuthorityChain(authorityId);
      info("oversight audit chain checked", { authorityId, ok: r.ok, lines: r.lines });
      return r.ok
        ? { ok: true, lines: r.lines, firstBreak: null }
        : { ok: false, lines: r.lines, firstBreak: { seq: r.seq, reason: r.break } };
    }),
);
