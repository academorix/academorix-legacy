import type { AppealView } from "../../contracts/appeals";
import type { Page } from "../../contracts/common";
import type { PortalApi, PortalAppeal, PortalCase } from "../../contracts/portal";
import { ApiError } from "../errors";
import { appealOf, fileAppealCore } from "./appeals";
import { authStateOf } from "./auth-data";
import { LOCAL_TODAY, type AcademyKey } from "./base";
import { caseIdOf, caseTimeline } from "./cases";
import { caseStanding, seedsOf } from "./cases-data";
import { decodeCursor, encodeCursor } from "./paging";
import { addDays, notFound } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";
import { opsOf } from "./ops-state";

/*
 * The academy's appeals through its own portal session. The session names the academy; no request
 * carries an academy id, and a case of another academy is the same `not_found` as one that does
 * not exist. The case is read with a stand-in official who has the whole jurisdiction in reach
 * (the portal never sees an official), and the answers are projected to what the academy may read.
 */

/** The academy the portal session is for, or `unauthenticated` with the session's own reason. */
function sessionAcademy(rt: FixtureRuntime): { key: AcademyKey; id: string } {
  const p = authStateOf(rt).portal;
  if (!p) throw new ApiError("unauthenticated", "Sign in to continue.");
  const now = rt.nowMs();
  const reason =
    p.endedAt !== null
      ? "session_revoked"
      : p.expiresAt <= now
        ? "session_expired"
        : p.idleExpiresAt <= now
          ? "session_idle"
          : null;
  if (reason)
    throw new ApiError("unauthenticated", "Your session ended. Sign in again.", [], reason);
  const academy = rt.world().academies.find((a) => a.id === p.academyId);
  if (!academy) throw new ApiError("unauthenticated", "Sign in to continue.");
  return { key: academy.key, id: academy.id };
}

/** The stand-in the case is read with: every office in reach, never shown to the academy. */
const standIn = (rt: FixtureRuntime): Caller => {
  const world = rt.world();
  return { world, official: world.official("licensing") };
};

function ownCase(rt: FixtureRuntime, academy: AcademyKey, caseId: string) {
  const caller = standIn(rt);
  const seed = seedsOf(rt.state).find((s) => caseIdOf(caller.world, s) === caseId);
  if (!seed || seed.academy !== academy) throw notFound();
  return { caller, seed, c: caseStanding(rt.state, seed) };
}

/** The appeal as the academy reads it. */
function projected(v: AppealView): PortalAppeal {
  const d = v.decision;
  return {
    appealId: v.id,
    caseId: v.caseId,
    caseTitleKey: v.caseTitleKey,
    status: v.status,
    filed: { on: v.filed.on, at: v.filed.at },
    against: {
      step: v.against.step,
      issuedOn: v.against.issuedOn,
      entry: v.against.entry,
      ...(v.against.measure ? { measure: v.against.measure } : {}),
    },
    window: v.window,
    grounds: v.grounds,
    documents: v.documents,
    hearing: v.hearing
      ? { date: v.hearing.date, time: v.hearing.time, held: v.hearing.held }
      : null,
    decisionDue: v.decisionDue,
    lateRuling: v.lateRuling
      ? { outcome: v.lateRuling.outcome, reason: v.lateRuling.reason, at: v.lateRuling.at }
      : null,
    // The recorder and the confirmations are the committee's: the academy reads the decision once it stands.
    decision:
      d?.decidedAt && d.reference
        ? {
            outcome: d.outcome,
            ...(d.newEnd ? { newEnd: d.newEnd } : {}),
            reasons: d.reasons,
            decidedAt: d.decidedAt,
            reference: d.reference,
          }
        : null,
  };
}

export function portalAppealsFixture(
  rt: FixtureRuntime,
): Pick<PortalApi, "listPortalCases" | "fileAppealAsAcademy" | "getPortalAppeal"> {
  return {
    listPortalCases: (query = {}) =>
      rt.read("listPortalCases", (): Page<PortalCase> => {
        const { key } = sessionAcademy(rt);
        const caller = standIn(rt);
        const cases: PortalCase[] = seedsOf(rt.state)
          .filter((s) => s.academy === key)
          .map((seed): PortalCase => {
            const c = caseStanding(rt.state, seed);
            const entries = caseTimeline(caller, c, rt.state);
            const against = c.measure
              ? "measure"
              : entries.some((e) => e.kind === "warning")
                ? "warning"
                : null;
            const entry = against ? [...entries].reverse().find((e) => e.kind === against) : null;
            const issuedOn = entry?.at.slice(0, 10);
            const days =
              against === "measure"
                ? caller.world.profile.appealWindowDays.measure
                : caller.world.profile.appealWindowDays.warning;
            const endsOn = issuedOn ? addDays(issuedOn, days) : null;
            return {
              caseId: caseIdOf(caller.world, seed),
              caseTitleKey: seed.titleKey,
              step: c.ladder,
              closed: c.closed,
              appealable:
                against && issuedOn && endsOn && !c.closed && !c.appeal
                  ? { step: against, issuedOn, windowEndsOn: endsOn, open: LOCAL_TODAY <= endsOn }
                  : null,
              appeal: c.appeal ? { status: c.appeal.status, filedOn: c.appeal.filedOn } : null,
            };
          });
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));
        const offset = decodeCursor(query.cursor, cases.length);
        return {
          items: cases.slice(offset, offset + limit),
          ...(offset + limit < cases.length ? { nextCursor: encodeCursor(offset + limit) } : {}),
          total: cases.length,
        };
      }),

    fileAppealAsAcademy: ({ idempotencyKey, ...input }) =>
      rt.write("fileAppealAsAcademy", idempotencyKey, (): PortalAppeal => {
        const { key } = sessionAcademy(rt);
        const { caller } = ownCase(rt, key, input.caseId);
        const view = fileAppealCore(rt, caller, { ...input, idempotencyKey }, { kind: "portal" });
        opsOf(rt).portalAppeals[view.caseId] = { caseSerial: view.id, at: rt.now() };
        return projected(view);
      }),

    getPortalAppeal: ({ caseId }) =>
      rt.read("getPortalAppeal", () => {
        const { key } = sessionAcademy(rt);
        const { caller } = ownCase(rt, key, caseId);
        const view = appealOf(rt, caller, caseId);
        if (!view) throw notFound();
        return projected(view);
      }),
  };
}
