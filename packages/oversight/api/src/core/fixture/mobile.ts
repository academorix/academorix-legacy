import type { OversightApi } from "../../contracts/api";
import type { PendingAction } from "../../contracts/approvals";
import type { Page } from "../../contracts/common";
import {
  DAY_BRIEF_KINDS,
  PUSH_PLATFORMS,
  SYNC_RECORD_KINDS,
  type DayBrief,
  type DayBriefLine,
  type MobileApi,
  type PushDevice,
  type PushPlatform,
  type SyncPullAnswer,
  type SyncRemoval,
  type SyncUpsert,
} from "../../contracts/mobile";
import { ApiError, isApiError } from "../errors";
import { sha256Hex } from "../sha256";
import { LOCAL_TODAY } from "./base";
import { decodeCursor, encodeCursor } from "./paging";
import type { FixtureRuntime } from "./runtime";

/*
 * The phone's calls on sample data (`contracts/mobile.ts`). The sync delta, the day brief and the
 * phone's approvals inbox are made from the fixture's own reads (`getInspectorHome`, `getVisitPack`,
 * `listApprovals`, `getSession`), so they answer exactly what those calls answer to the caller and
 * never hold a rule of their own. Push devices are kept in `FixtureState.pushDevices` by device id,
 * with a SHA-256 of the token: the fixture sends nothing and keeps no token.
 */

/** One push device as the fixture keeps it: the token only as its hash. */
export interface StoredPushDevice {
  deviceId: string;
  officialId: string;
  authorityId: string;
  platform: PushPlatform;
  tokenHash: string;
  appVersion: string;
  locale: string;
  registeredAt: string;
  lastSeenAt: string;
}

const SYNC_CURSOR = /^s1\.(\d{1,9})$/;
/** How many cursors the fixture remembers; an older one answers `reset`. */
const SYNC_CURSORS_KEPT = 64;
const SYNC_DEFAULT_LIMIT = 100;
const SYNC_RETRY_SECONDS = 60;
const TOKEN = /^[\x21-\x7e]{16,4096}$/;
const APP_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}( \(\d{1,9}\))?$/;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;

const invalid = (field: string, message: string) =>
  new ApiError("invalid_argument", message, [{ field, message }]);

const hashOf = (text: string) => sha256Hex(new TextEncoder().encode(text));

/** A record's version: changes when anything it carries does. */
const versionOf = (record: unknown) => hashOf(JSON.stringify(record)).slice(0, 16);

interface SyncSnapshot {
  officialId: string;
  authorityId: string;
  /** `kind:id` → version, what the phone holds after this cursor. */
  versions: ReadonlyMap<string, string>;
}

interface Row {
  key: string;
  upsert: SyncUpsert;
}

const kindRank = (kind: SyncUpsert["kind"]) => SYNC_RECORD_KINDS.indexOf(kind);

export function mobileFixture(rt: FixtureRuntime, reads: () => OversightApi): MobileApi {
  const cursors = new Map<string, SyncSnapshot>();
  let cursorSeq = 0;

  const remember = (snapshot: SyncSnapshot): string => {
    cursorSeq += 1;
    const cursor = `s1.${cursorSeq}`;
    cursors.set(cursor, snapshot);
    while (cursors.size > SYNC_CURSORS_KEPT) {
      const oldest = cursors.keys().next();
      if (oldest.done) break;
      cursors.delete(oldest.value);
    }
    return cursor;
  };

  /** Every approval waiting for the caller's decision, soonest to expire first. */
  const waitingApprovals = async (): Promise<PendingAction[]> => {
    const api = reads();
    const out: PendingAction[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.listApprovals({ scope: "mine", state: "pending", cursor, limit: 100 });
      out.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return out.sort(
      (a, b) => a.expiresAt.localeCompare(b.expiresAt) || a.approvalId.localeCompare(b.approvalId),
    );
  };

  /** What the phone keeps now, for the caller, in the delta's order. */
  const currentRows = async (conducts: boolean): Promise<Row[]> => {
    const api = reads();
    const rows: Row[] = [];
    const add = (upsert: SyncUpsert) => rows.push({ key: `${upsert.kind}:${upsert.id}`, upsert });
    if (conducts) {
      const home = await api.getInspectorHome();
      for (const stop of home.visits) {
        add({
          kind: "visit",
          id: stop.inspection.id,
          version: versionOf(stop),
          visit: { row: stop.inspection, stop },
        });
      }
      for (const row of home.next) {
        add({ kind: "visit", id: row.id, version: versionOf(row), visit: { row, stop: null } });
      }
      for (const stop of home.visits) {
        if (!stop.canOpenChecklist || stop.reassignedAt) continue;
        try {
          const pack = await api.getVisitPack({ inspectionId: stop.inspection.id });
          add({ kind: "visit_pack", id: pack.inspectionId, version: versionOf(pack), pack });
        } catch (error) {
          // A visit with no pack for this caller (not theirs any more, or none pinned): nothing to keep.
          if (!isApiError(error)) throw error;
          if (error.code !== "not_found" && error.code !== "failed_precondition") throw error;
        }
      }
    }
    for (const approval of await waitingApprovals()) {
      add({
        kind: "approval",
        id: approval.approvalId,
        version: versionOf(approval),
        approval,
      });
    }
    return rows.sort(
      (a, b) =>
        kindRank(a.upsert.kind) - kindRank(b.upsert.kind) || a.upsert.id.localeCompare(b.upsert.id),
    );
  };

  return {
    syncPull: async (query = {}) => {
      const { sinceCursor, limit = SYNC_DEFAULT_LIMIT } = query;
      const who = await rt.read("syncPull", () => {
        if (!Number.isInteger(limit) || limit < 1 || limit > 200)
          throw invalid("limit", "The limit is 1 to 200.");
        if (sinceCursor !== undefined && !SYNC_CURSOR.test(sinceCursor))
          throw invalid("sinceCursor", "Use the cursor the last answer sent.");
        const { world, official } = rt.caller();
        return {
          officialId: official.id,
          authorityId: world.authority.id,
          conducts: official.can.conductInspections,
          now: world.now,
        };
      });
      const held = sinceCursor === undefined ? undefined : cursors.get(sinceCursor);
      const ours =
        held !== undefined &&
        held.officialId === who.officialId &&
        held.authorityId === who.authorityId;
      const base: ReadonlyMap<string, string> = ours ? held.versions : new Map();
      const rows = await currentRows(who.conducts);
      const present = new Set(rows.map((r) => r.key));
      const removals: SyncRemoval[] = [];
      for (const key of base.keys()) {
        if (present.has(key)) continue;
        const [kind, ...id] = key.split(":");
        const known = SYNC_RECORD_KINDS.find((k) => k === kind);
        if (known) removals.push({ kind: known, id: id.join(":") });
      }
      const changed = rows.filter((r) => base.get(r.key) !== r.upsert.version);
      const taken = changed.slice(0, limit);
      const next = new Map(base);
      for (const r of removals) next.delete(`${r.kind}:${r.id}`);
      for (const r of taken) next.set(r.key, r.upsert.version);
      const answer: SyncPullAnswer = {
        cursor: remember({
          officialId: who.officialId,
          authorityId: who.authorityId,
          versions: next,
        }),
        upserts: taken.map((r) => r.upsert),
        removals,
        hasMore: changed.length > taken.length,
        reset: sinceCursor !== undefined && !ours,
        serverNow: who.now,
        retryAfterSeconds: SYNC_RETRY_SECONDS,
      };
      return answer;
    },

    registerPushDevice: (input) =>
      rt.write("registerPushDevice", input.idempotencyKey, (): PushDevice => {
        const { world, official } = rt.caller();
        const { platform, token, appVersion, locale } = input;
        if (!PUSH_PLATFORMS.some((p) => p === platform))
          throw invalid("platform", "Choose ios or android.");
        if (typeof token !== "string" || !TOKEN.test(token))
          throw invalid("token", "The push token is not one a push service gives.");
        if (typeof appVersion !== "string" || !APP_VERSION.test(appVersion))
          throw invalid("appVersion", "Send the app's version as 1.2.3 or 1.2.3 (45).");
        if (typeof locale !== "string" || !LOCALE.test(locale))
          throw invalid("locale", "Send the app's language as a language tag.");
        const tokenHash = hashOf(token);
        const devices = { ...rt.state.pushDevices };
        // One install is one device: a token another official registered moves to the caller.
        const before = Object.values(devices).find((d) => d.tokenHash === tokenHash);
        const sameOwner =
          before !== undefined &&
          before.officialId === official.id &&
          before.authorityId === world.authority.id;
        if (before && !sameOwner) delete devices[before.deviceId];
        const deviceId = sameOwner
          ? before.deviceId
          : `pd_${hashOf(`${world.authority.id}:${official.id}:${tokenHash}`).slice(0, 16)}`;
        const stored: StoredPushDevice = {
          deviceId,
          officialId: official.id,
          authorityId: world.authority.id,
          platform,
          tokenHash,
          appVersion,
          locale,
          registeredAt: sameOwner ? before.registeredAt : world.now,
          lastSeenAt: world.now,
        };
        devices[deviceId] = stored;
        rt.state.pushDevices = devices;
        return {
          deviceId,
          platform,
          appVersion,
          locale,
          registeredAt: stored.registeredAt,
          lastSeenAt: stored.lastSeenAt,
        };
      }),

    unregisterPushDevice: ({ deviceId, idempotencyKey }) =>
      rt.write("unregisterPushDevice", idempotencyKey, (): void => {
        const { world, official } = rt.caller();
        const device = rt.state.pushDevices[deviceId];
        if (
          !device ||
          device.officialId !== official.id ||
          device.authorityId !== world.authority.id
        )
          throw new ApiError("not_found", "Not found.");
        const { [deviceId]: _gone, ...rest } = rt.state.pushDevices;
        rt.state.pushDevices = rest;
      }),

    getDayBrief: async () => {
      const who = await rt.read("getDayBrief", () => {
        const { official } = rt.caller();
        return { conducts: official.can.conductInspections };
      });
      const api = reads();
      const session = await api.getSession();
      let visits: DayBrief["visits"] = null;
      if (who.conducts) {
        const home = await api.getInspectorHome();
        const isClosed = (s: (typeof home.visits)[number]) =>
          s.lock?.state === "closed" || s.inspection.status === "done";
        const open = home.visits.find((s) => !isClosed(s) && !s.reassignedAt);
        visits = {
          total: home.visits.length,
          closed: home.visits.filter(isClosed).length,
          next: open
            ? {
                inspectionId: open.inspection.id,
                academy: open.inspection.academy,
                time: open.inspection.time,
              }
            : null,
        };
      }
      const waiting = await waitingApprovals();
      const soonest = waiting[0]?.expiresAt ?? null;
      const { counts } = session;
      const brief: Omit<DayBrief, "lines"> = {
        date: LOCAL_TODAY,
        serverNow: session.now,
        visits,
        approvals: { waiting: waiting.length, soonestExpiresAt: soonest },
        alerts: counts.alerts,
        cases: counts.cases,
        requests: counts.requests,
        evidence: counts.evidence,
      };
      return { ...brief, lines: briefLines(brief) };
    },

    listMyApprovals: async (query = {}) => {
      const { cursor, limit = 25 } = query;
      await rt.read("listMyApprovals", () => {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100)
          throw invalid("limit", "The limit is 1 to 100.");
        rt.caller();
        return null;
      });
      const all = await waitingApprovals();
      const offset = decodeCursor(cursor, all.length);
      const items = all.slice(offset, offset + limit);
      const end = offset + items.length;
      const page: Page<PendingAction> = {
        items,
        total: all.length,
        ...(end < all.length ? { nextCursor: encodeCursor(end) } : {}),
      };
      return page;
    },
  };
}

/** The brief's lines: the kinds with something in them, urgent first, then in the kinds' order. */
export function briefLines(brief: Omit<DayBrief, "lines">): DayBriefLine[] {
  const today = brief.date;
  const counted: Record<(typeof DAY_BRIEF_KINDS)[number], { count: number; urgent: boolean }> = {
    visits: {
      count: brief.visits ? brief.visits.total - brief.visits.closed : 0,
      urgent: false,
    },
    approvals: {
      count: brief.approvals.waiting,
      urgent:
        brief.approvals.soonestExpiresAt !== null &&
        brief.approvals.soonestExpiresAt.slice(0, 10) <= today,
    },
    alerts: { count: brief.alerts?.open ?? 0, urgent: (brief.alerts?.serious ?? 0) > 0 },
    cases: { count: brief.cases ?? 0, urgent: false },
    requests: { count: brief.requests ?? 0, urgent: false },
    evidence: { count: brief.evidence ?? 0, urgent: false },
  };
  const lines = DAY_BRIEF_KINDS.map((kind) => ({ kind, ...counted[kind] })).filter(
    (l) => l.count > 0,
  );
  return [...lines.filter((l) => l.urgent), ...lines.filter((l) => !l.urgent)];
}
