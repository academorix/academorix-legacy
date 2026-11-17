import type {
  Change,
  ChangeFeed,
  ChangeKind,
  LiveApi,
  LiveCounter,
  LiveSurface,
  LiveSurfaceStatus,
} from "../contracts/live";
import type { OversightSection } from "../contracts/session";
import { ApiError } from "../core/errors";
import { opsOf } from "./ops-state";
import type { FixtureRuntime } from "./runtime";

/*
 * LIVE DATA on sample data. The change feed is made from what the demo's writes do: the runtime
 * notes the method of every successful write (`recordWrite`) and the feed turns a method into the
 * kinds of change a real server would announce. Nothing about the record travels (the method
 * only), and the feed is cut to the caller's sections. Cursors are `ch1.<sequence>`.
 */

const PREFIX = "ch1.";
const iso = (ms: number) => new Date(ms).toISOString();
const cursorOf = (seq: number) => `${PREFIX}${seq}`;

interface Mapped {
  kind: ChangeKind;
  needs: OversightSection | "access";
  refresh: readonly string[];
  counter?: LiveCounter;
}

const ALERTS = ["alerts", "session", "overview"] as const;
const REQUESTS = ["requests", "session"] as const;
const CASES = ["cases", "session", "overview"] as const;

/** What a write announces. A method not named here announces nothing. */
const BY_METHOD: Record<string, readonly Mapped[]> = {
  logUnlicensedOperator: [{ kind: "alert.created", needs: "alerts", refresh: ALERTS }],
  logSafetyCall: [{ kind: "alert.created", needs: "alerts", refresh: ALERTS }],
  acknowledgeAlert: [
    { kind: "count.changed", needs: "alerts", refresh: ALERTS, counter: "alerts" },
  ],
  assignAlert: [{ kind: "count.changed", needs: "alerts", refresh: ALERTS, counter: "alerts" }],
  dismissAlert: [{ kind: "count.changed", needs: "alerts", refresh: ALERTS, counter: "alerts" }],
  createRequest: [
    { kind: "request.updated", needs: "requests", refresh: REQUESTS },
    { kind: "approval.requested", needs: "access", refresh: ["access", "session"] },
    { kind: "count.changed", needs: "requests", refresh: REQUESTS, counter: "requests" },
  ],
  approveRequest: [
    { kind: "request.updated", needs: "requests", refresh: REQUESTS },
    { kind: "count.changed", needs: "requests", refresh: REQUESTS, counter: "requests" },
  ],
  declineRequest: [
    { kind: "request.updated", needs: "requests", refresh: REQUESTS },
    { kind: "count.changed", needs: "requests", refresh: REQUESTS, counter: "requests" },
  ],
  closeRequest: [
    { kind: "request.updated", needs: "requests", refresh: REQUESTS },
    { kind: "count.changed", needs: "requests", refresh: REQUESTS, counter: "requests" },
  ],
  issueCaseStep: [
    { kind: "case.updated", needs: "cases", refresh: CASES },
    { kind: "count.changed", needs: "cases", refresh: CASES, counter: "cases" },
  ],
  openCase: [
    { kind: "case.updated", needs: "cases", refresh: CASES },
    { kind: "count.changed", needs: "cases", refresh: CASES, counter: "cases" },
  ],
  fileAppeal: [{ kind: "case.updated", needs: "cases", refresh: CASES }],
  fileAppealAsAcademy: [{ kind: "case.updated", needs: "cases", refresh: CASES }],
  decideLateAppeal: [{ kind: "case.updated", needs: "cases", refresh: CASES }],
  proposeAppealDecision: [{ kind: "case.updated", needs: "cases", refresh: CASES }],
  confirmAppealDecision: [{ kind: "case.updated", needs: "cases", refresh: CASES }],
  decideEvidence: [
    {
      kind: "count.changed",
      needs: "evidence",
      refresh: ["evidence", "session"],
      counter: "evidence",
    },
  ],
  returnEvidenceUnread: [
    {
      kind: "count.changed",
      needs: "evidence",
      refresh: ["evidence", "session"],
      counter: "evidence",
    },
  ],
  requestPackPublication: [
    { kind: "approval.requested", needs: "access", refresh: ["access", "standards", "session"] },
  ],
};

/** The approvals engine's own calls announce an approval too, whatever they are called. */
const APPROVAL_CALL = /^(request|submit|send)\w*Approval$/;

const SURFACES: readonly {
  surface: LiveSurface;
  needs: OversightSection | "access" | null;
  staleAfterSeconds: number;
}[] = [
  { surface: "rail_counts", needs: null, staleAfterSeconds: 60 },
  { surface: "alerts", needs: "alerts", staleAfterSeconds: 60 },
  { surface: "requests", needs: "requests", staleAfterSeconds: 60 },
  { surface: "approvals", needs: "access", staleAfterSeconds: 120 },
  { surface: "cases", needs: "cases", staleAfterSeconds: 120 },
  { surface: "evidence", needs: "evidence", staleAfterSeconds: 120 },
  { surface: "calls", needs: "calls", staleAfterSeconds: 10 },
  { surface: "wall", needs: "wall", staleAfterSeconds: 300 },
];

export function liveFixture(rt: FixtureRuntime): LiveApi {
  const may = (
    can: { sections: readonly OversightSection[]; viewAccess: boolean },
    n: Mapped["needs"] | null,
  ) => n === null || (n === "access" ? can.viewAccess : can.sections.includes(n));

  return {
    getLiveStatus: () =>
      rt.read("getLiveStatus", () => {
        const { official } = rt.caller();
        const now = rt.now();
        const lost = rt.state.shows.connectionLost;
        const surfaces: LiveSurfaceStatus[] = SURFACES.filter((s) =>
          may(official.can, s.needs),
        ).map((s) => ({
          surface: s.surface,
          // The demo's "Connection lost": the wall's source is gone, the rest are late.
          asOf: iso(lost ? now - 6 * 60_000 : now),
          staleAfterSeconds: s.staleAfterSeconds,
          connection: lost ? (s.surface === "wall" ? "offline" : "delayed") : "live",
        }));
        return { serverNow: iso(now), surfaces, retryAfterSeconds: 30 };
      }),

    listChanges: ({ sinceCursor, limit = 50 } = {}) =>
      rt.read("listChanges", (): ChangeFeed => {
        const { official } = rt.caller();
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const ops = opsOf(rt);
        const head = ops.changeSeq;
        if (sinceCursor === undefined || sinceCursor === "")
          return {
            cursor: cursorOf(head),
            changes: [],
            hasMore: false,
            reset: false,
            retryAfterSeconds: 5,
          };
        const m = sinceCursor.startsWith(PREFIX)
          ? /^\d+$/.exec(sinceCursor.slice(PREFIX.length))
          : null;
        if (!m)
          throw new ApiError("invalid_argument", "Unknown cursor.", [
            { field: "sinceCursor", message: "Use the cursor the last answer sent." },
          ]);
        const since = Number(m[0]);
        const oldest = ops.changes[0]?.seq ?? head + 1;
        // A cursor ahead of the feed (a reset demo) or behind what is held: ask everything again.
        if (since > head || since < oldest - 1)
          return {
            cursor: cursorOf(head),
            changes: [],
            hasMore: false,
            reset: true,
            retryAfterSeconds: 5,
          };
        const out: Change[] = [];
        let last = since;
        let hasMore = false;
        for (const w of ops.changes.filter((c) => c.seq > since)) {
          const mapped =
            BY_METHOD[w.method] ??
            (APPROVAL_CALL.test(w.method)
              ? [
                  {
                    kind: "approval.requested",
                    needs: "access",
                    refresh: ["access", "session"],
                  } as Mapped,
                ]
              : []);
          const mine = mapped.filter((x) => may(official.can, x.needs));
          if (out.length + mine.length > limit && out.length > 0) {
            hasMore = true;
            break;
          }
          for (const x of mine)
            out.push({
              cursor: cursorOf(w.seq),
              at: iso(w.at),
              kind: x.kind,
              refresh: x.refresh,
              ...(x.counter ? { counter: x.counter } : {}),
            });
          last = w.seq;
        }
        return {
          cursor: cursorOf(last),
          changes: out,
          hasMore,
          reset: false,
          retryAfterSeconds: hasMore ? 0 : out.length ? 2 : 5,
        };
      }),
  };
}
