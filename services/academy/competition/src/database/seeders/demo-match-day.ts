import { validateMatchLogEvent, type MatchLogEvent, type MatchLogKind } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../lib/authz";
import { guard } from "../../../../../lib/errors";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import {
  CompSquadRow,
  CompTeamRow,
  EntryRow,
  FixtureRow,
  MatchEventRow,
} from "../entities/entities";
import { getOrm } from "../orm";

/*
 * Demo world — Match Day's event log for the league fixture the competition seed already played
 * (notifications/dev-seed-competition.ts: our first fixture, result entered). Private; only where
 * the seed policy allows demo data (never production); called as the academy's owner by
 * tenancy/demo-world-development.ts (ACA-1919: competition.match_events was the one Match Day
 * table the demo world left empty).
 *
 * Written straight to this service's own table, matching the entered score: a kickoff with the
 * starting players, our goals (scorer and assist from the squad, the demo world's fictional
 * athletes), the opponent's goals (never a name: the other side is never recorded), a half-time,
 * one substitution when the squad has a bench, and full time. No event is published: nothing is
 * notified and no model is called; development computes the match stats from this log through its
 * own demo step. Idempotent: a fixture that already has events gets none.
 */

export interface SeedDemoMatchDayResponse {
  fixtureId: string | null;
  events: number;
  alreadySeeded: boolean;
  /** The played fixture's facts, for the development and assistant demo steps (ids, no person). */
  match: {
    teamId: string;
    teamName: string;
    scopePath: string;
    sportKey: string;
    ours: number;
    theirs: number;
  } | null;
}

const MINUTE = 60_000;

export const seedDemoMatchDay = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/competition/demo/seed-match-day",
    tags: ["writes-as-caller"],
  },
  async (): Promise<SeedDemoMatchDayResponse> =>
    guard(async () => {
      assertDemoSeedAllowed();
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const played = await em.find(
          FixtureRow,
          { status: "completed", teamId: { $ne: null } },
          { orderBy: { startsAt: "asc" } },
        );
        const f = played.find(
          (x) => x.result?.kind === "score" && x.awayEntryId !== null && x.teamId !== null,
        );
        if (!f || f.result?.kind !== "score")
          return { fixtureId: null, events: 0, alreadySeeded: false, match: null };
        const fixtureId = f.id as string;
        const team = await em.findOne(
          CompTeamRow,
          { id: f.teamId as never },
          { filters: { scope: false } },
        );
        const home = await em.findOne(EntryRow, { id: f.homeEntryId as never });
        const oursAtHome = home?.teamId === f.teamId;
        const ours = (oursAtHome ? f.result.home : f.result.away) ?? 0;
        const theirs = (oursAtHome ? f.result.away : f.result.home) ?? 0;
        const match = team
          ? {
              teamId: team.id as string,
              teamName: team.name,
              scopePath: team.scopePath,
              sportKey: team.sportKey,
              ours,
              theirs,
            }
          : null;
        if (await em.count(MatchEventRow, { fixtureId: fixtureId as never }))
          return { fixtureId, events: 0, alreadySeeded: true, match };

        const squad = (
          await em.find(
            CompSquadRow,
            { teamId: f.teamId as never, active: true },
            { orderBy: { athleteId: "asc" } },
          )
        ).map((s) => s.athleteId as string);
        if (squad.length < 2) return { fixtureId, events: 0, alreadySeeded: false, match };
        const starters = squad.slice(0, Math.min(11, squad.length));
        const bench = squad.slice(starters.length);

        type Ev = Omit<MatchLogEvent, "id" | "clientEventId" | "recordedAt" | "voidedAt">;
        const blank = {
          side: null,
          athleteId: null,
          assistAthleteId: null,
          inAthleteId: null,
          outAthleteId: null,
          card: null,
          onPitch: [] as string[],
          noteText: null,
        };
        const ev = (kind: MatchLogKind, minute: number, period: number, x: Partial<Ev> = {}) =>
          ({ ...blank, kind, minute, period, ...x }) as Ev;
        const log: Ev[] = [ev("kickoff", 0, 1, { onPitch: starters })];
        const goalMinutes = [12, 34, 58, 71, 83];
        for (let i = 0; i < ours; i++) {
          const scorer = starters[(i * 3 + 1) % starters.length]!;
          const helper = starters[(i * 3 + 2) % starters.length]!;
          const minute = goalMinutes[i % goalMinutes.length]! + Math.floor(i / goalMinutes.length);
          log.push(
            ev("goal", minute, minute > 45 ? 2 : 1, {
              side: "ours",
              athleteId: scorer,
              assistAthleteId: helper === scorer ? null : helper,
            }),
          );
        }
        for (let i = 0; i < theirs; i++) {
          const minute = 40 + i * 9;
          log.push(ev("goal", minute, minute > 45 ? 2 : 1, { side: "theirs" }));
        }
        log.push(ev("period_end", 45, 1));
        if (bench.length)
          log.push(
            ev("substitution", 60, 2, {
              inAthleteId: bench[0]!,
              outAthleteId: starters[starters.length - 1]!,
            }),
          );
        log.push(ev("full_time", 90, 2));
        log.sort((x, y) => x.period - y.period || x.minute - y.minute);
        for (const e of log) {
          const why = validateMatchLogEvent(e);
          if (why) throw new Error(`demo match event ${e.kind}: ${why}`);
        }

        log.forEach((e, i) =>
          em.create(MatchEventRow, {
            id: newPublicId("matchEvent"),
            tenantId: a.tenantID as never,
            fixtureId: fixtureId as never,
            kind: e.kind,
            minute: e.minute,
            period: e.period,
            side: e.side,
            athleteId: e.athleteId as never,
            assistAthleteId: e.assistAthleteId as never,
            inAthleteId: e.inAthleteId as never,
            outAthleteId: e.outAthleteId as never,
            card: e.card,
            onPitch: [...e.onPitch],
            noteText: null,
            clientEventId: `demo-${String(i).padStart(2, "0")}`,
            recordedBy: a.userID as never,
            recordedAt: new Date(f.startsAt.getTime() + e.minute * MINUTE),
            voidedAt: null,
            voidedBy: null,
          }),
        );
        await em.flush();
        return { fixtureId, events: log.length, alreadySeeded: false, match };
      });
    }),
);
