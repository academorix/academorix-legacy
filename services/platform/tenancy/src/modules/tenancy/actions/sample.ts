import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { error as logError, info, warn } from "encore.dev/log";
import { attendance, commerce, notifications, people, scheduling, tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard, withCode } from "../../../../../../lib/errors";
import { purgeSampleRows } from "../../../../../../lib/seed/sample-data";
import { mapLimit, DEMO_RPC_LIMIT } from "../../../../../../lib/seed/map-limit";
import { SERVICES } from "../../../database/seeders/demo-run";
import { TenantRow } from "../../../database/entities/entities";
import { loadConfig } from "../services/tree";
import { getOrm } from "../../../database/orm";

/*
 * The per-academy sample-data engine (S.66, spec 045 Req 11; docs/runbooks/staging.md "per-tenant sample
 * data"), called by onboarding's "Start with sample data" / "Remove sample data".
 *
 *   seedSampleTenant   creates, as the calling owner and through the owners' own endpoints (so
 *                      every read model is built the production way): a sample branch with one
 *                      (minimal) or two (full) squads, a season, a membership plan, adult sample
 *                      athletes enrolled in each squad (no guardian accounts: nothing is sent to
 *                      anyone), a session starting soon per squad and its attendance register.
 *                      Every record's public id goes into `sample_records` as it is created.
 *   removeSampleData   fans the registered ids out to every service's private `purgeSample`
 *                      (services/lib/seed/sample-data.ts), which deletes this tenant's rows that
 *                      reference them; tenancy's own rows and the registry go last.
 *
 * Both are internal (onboarding's client); tenant and actor come from the propagated AuthData.
 */

export type SampleEngineSize = "none" | "minimal" | "full";

export interface SampleEngineResult {
  /** Records per kind, e.g. `{ athletes: 6, teams: 2 }`. */
  counts: Record<string, number>;
}

const DAY = 86_400_000;
const FIRST = ["Adam", "Lina", "Omar", "Maya", "Yusuf", "Noor", "Karim", "Sara", "Ziad", "Hana"];
const LAST = ["Haddad", "Nasser", "Saleh", "Khoury", "Rahman", "Aziz"];

/** "2026-10-01T17:00" in `zone` for an instant. */
function localOf(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}

/** The job's `step` key (the console words it) once a kind of record is in. */
const STEP: Record<string, string> = {
  branch: "structure",
  season: "structure",
  plan: "plan",
  staff: "coach",
  team: "squads",
  athlete: "athletes",
  session: "sessions",
};

const PLURAL: Record<string, string> = {
  branch: "branches",
  team: "teams",
  season: "seasons",
  plan: "plans",
  athlete: "athletes",
  session: "sessions",
  register: "registers",
  staff: "coaches",
};

/**
 * Records the seed creates for `size` — the progress bar's total (rows 20.3 / 20.14): an optional
 * branch, a season, a plan, the sample coach, then per squad its node, athletes and session, and one register.
 */
export function sampleRecordTotal(size: SampleEngineSize, withBranch: boolean): number {
  if (size === "none") return 0;
  const squads = size === "full" ? 2 : 1;
  const perSquad = size === "full" ? 6 : 3;
  return (withBranch ? 1 : 0) + 3 + squads * (perSquad + 2) + 1;
}

async function record(tenantId: string, recordId: string, service: string, kind: string) {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO sample_records (tenant_id, record_id, service, kind) VALUES (?::uuid, ?, ?, ?)
       ON CONFLICT (tenant_id, record_id) DO NOTHING`,
      [fromPublicId("tenant", tenantId), recordId, service, kind],
    ),
  );
}

export const seedSampleTenant = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/sample/seed",
    tags: ["writes-as-caller"],
  },
  async (req: { size: SampleEngineSize; jobId?: string | null }): Promise<SampleEngineResult> =>
    guard(async () => {
      const a = tenantCaller();
      if (!["none", "minimal", "full"].includes(req.size))
        throw coded.invalidArgument(
          "tenancy_size_must_be_none_minimal",
          "size must be none, minimal or full",
        );
      const counts: Record<string, number> = {};
      if (req.size === "none") return { counts };
      let done = 0;
      let total: number | null = null;
      // Progress on the member's background job; best effort — a missed tick never fails the seed.
      let step: string | null = null;
      const tick = async () => {
        done++;
        if (!req.jobId) return;
        await notifications
          .updateBackgroundJob({ jobId: req.jobId, done, total, step })
          .catch((e: unknown) =>
            warn("tenancy: sample progress not reported", {
              error: e instanceof Error ? e.message : String(e),
            }),
          );
      };
      const note = async (id: string, service: string, kind: string) => {
        step = STEP[kind] ?? step;
        await record(a.tenantID, id, service, kind);
        const k = PLURAL[kind] ?? kind;
        counts[k] = (counts[k] ?? 0) + 1;
        await tick();
      };
      const key = (...p: string[]) => `sample-${a.tenantID}-${p.join("-")}`.slice(0, 128);
      const orm = await getOrm();
      const { tenant, levels } = await withTenant(orm, a, async (em) => ({
        tenant: await em.findOne(TenantRow, { id: a.tenantID as never }),
        levels: (await loadConfig(em)).enabled,
      }));
      if (!tenant) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const sportKey =
        tenant.sports.find((s) => s.enabled)?.sportKey ?? tenant.sports[0]?.sportKey ?? null;
      if (!sportKey)
        throw coded.failedPrecondition(
          "tenancy_choose_your_academy_sports_before_loading",
          "Choose your academy's sports before loading sample data",
        );
      const currency = tenant.reportingCurrency;
      total = sampleRecordTotal(req.size, levels.includes("branch"));
      const squads = req.size === "full" ? 2 : 1;
      const perSquad = req.size === "full" ? 6 : 3;
      const now = Date.now();
      const today = new Date(now).toISOString().slice(0, 10);

      // 1. Structure: a sample branch (when the academy uses branches; else squads sit on the
      //    academy itself), its squads, a season (tenancy).
      const root = await tenancy.rootScope();
      let squadParent = root.id;
      if (levels.includes("branch")) {
        const branch = await tenancy.saveScopeNode({
          idempotencyKey: key("branch"),
          type: "branch",
          parentId: root.id,
          name: "Sample branch",
        });
        await note(branch.id, "tenancy", "branch");
        squadParent = branch.id;
      }
      const season = await tenancy.saveSeason({
        name: "Sample season",
        status: "active",
        startsOn: new Date(now - 30 * DAY).toISOString().slice(0, 10),
        endsOn: new Date(now + 150 * DAY).toISOString().slice(0, 10),
      });
      await note(season.id, "tenancy", "season");

      // 2. A membership plan (commerce).
      const priceMinor = 30_000;
      const plan = await commerce.upsertPlan({
        idempotencyKey: key("plan"),
        name: "Sample monthly membership",
        cadence: "monthly",
        priceMinor,
        currency,
        description: "Sample data — remove it from Settings when you're ready.",
        active: true,
      });
      await note(plan.id, "commerce", "plan");

      // A session with athletes needs a coach (the ratio rule stays): the sample's own coach, a
      // staff record without a login, heads every sample squad.
      const coach = await tenancy.saveStaff({
        userId: null,
        name: "Sample coach",
        title: "Head coach",
      });
      await note(coach.staffId, "tenancy", "staff");

      const { timeZone } = await scheduling.scheduleCalendar();
      const soon = new Date(now + 20 * 60_000);
      soon.setUTCSeconds(0, 0);

      for (let s = 0; s < squads; s++) {
        // 3. A squad: node + profile, synced straight into people and scheduling (the
        //    team-changed delivery that follows is an idempotent no-op).
        const name = `Sample squad ${String.fromCharCode(65 + s)}`;
        const node = await tenancy.saveScopeNode({
          idempotencyKey: key("team", String(s)),
          type: "team",
          parentId: squadParent,
          name,
        });
        await note(node.id, "tenancy", "team");
        const teamId = toPublicId("team", fromPublicId("scope", node.id));
        const snap = await tenancy.saveTeam({
          teamId,
          name,
          sportKey,
          ageGroup: "Senior",
          level: "development",
          capacity: 20,
          status: "active",
          seasonId: season.id,
          ageRule: null,
          registrationWindow: null,
          plan: {
            id: plan.id,
            name: "Sample monthly membership",
            price: { amountMinor: priceMinor, currency },
          },
          coaches: [{ staffId: coach.staffId, role: "head_coach" }],
        });
        await people.syncTeam({
          tenantId: a.tenantID,
          team: {
            id: snap.teamId,
            scopeId: snap.scopeId,
            scopePath: snap.scopePath,
            branchScopeId: snap.branch?.scopeId ?? snap.scopeId,
            branchPath: snap.branch?.path ?? snap.scopePath,
            branchName: snap.branch?.name ?? "",
            seasonId: season.id,
            seasonName: season.name,
            seasonStatus: season.status,
            name: snap.name,
            sportKey: snap.sportKey,
            ageGroup: snap.ageGroup,
            level: snap.level,
            capacity: snap.capacity,
            status: snap.status,
            ageRule: snap.ageRule,
            coachUserIds: [],
            plan: snap.plan,
            registrationWindow: snap.registrationWindow,
          },
        });
        await scheduling.syncTeam({
          teamId,
          name: snap.name,
          sportKey: snap.sportKey,
          ageGroup: snap.ageGroup,
          branchScopeId: snap.branch?.scopeId ?? null,
          branchName: snap.branch?.name ?? "",
          coachStaffIds: [coach.staffId],
          status: "active",
        });

        // 4. Adult athletes (no guardian accounts, so no invitation goes out), enrolled (people).
        for (let i = 0; i < perSquad; i++) {
          const n = s * perSquad + i;
          const created = await people.createAthlete({
            idempotencyKey: key("athlete", String(n)),
            athlete: {
              firstName: FIRST[n % FIRST.length]!,
              lastName: LAST[n % LAST.length]!,
              dateOfBirth: `${2000 + (n % 6)}-0${1 + (n % 9)}-1${n % 10}`,
              gender: n % 2 ? "female" : "male",
              medicalNotes: null,
            },
            guardians: [],
            documents: [],
            enrollment: { teamId, squadRole: "player", jerseyNumber: 2 + i },
            membership: null,
            ageOverride: true,
          });
          await note(created.athlete.id, "people", "athlete");
        }

        // 5. A session starting soon (scheduling) and its register (attendance).
        const made = await scheduling.createSessions({
          idempotencyKey: key("session", String(s)),
          teamId,
          kind: "training",
          title: `${name} training`,
          startLocal: localOf(new Date(soon.getTime() + s * 90 * 60_000), timeZone),
          durationMinutes: 60,
          resourceIds: [],
          coachStaffIds: [coach.staffId],
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: false,
            opensDaysBefore: 7,
            closesHoursBefore: 0,
            reminderHoursBefore: 0,
          },
          notes: null,
          acknowledgeWarnings: true,
        });
        const eventId = made.eventIds[0];
        if (!eventId) throw APIError.internal("the sample session was not created");
        await note(eventId, "scheduling", "session");
        const { roster } = await people.teamRoster({ teamId });
        await scheduling.syncRoster({
          teamId,
          members: roster.map((r) => ({
            athleteId: r.athleteId,
            firstName: r.firstName,
            lastName: r.lastName,
            dateOfBirth: r.dateOfBirth,
            jerseyNumber: r.jerseyNumber,
          })),
        });
        if (s === 0) {
          const { roster: expected } = await scheduling.sessionInfo({ eventId });
          await attendance.saveAttendance({
            idempotencyKey: key("register", String(s)),
            eventId,
            version: 0,
            submit: false,
            marks: expected.map((r, i) =>
              i === 1
                ? { athleteId: r.athleteId, status: "late", minutesLate: 5, note: null }
                : { athleteId: r.athleteId, status: "present", note: null },
            ),
          });
          counts.registers = (counts.registers ?? 0) + 1;
          await tick();
        }
      }
      info("tenancy: sample data loaded", { size: req.size, counts, today });
      return { counts };
    }),
);

export const removeSampleData = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/sample/remove",
    tags: ["writes-as-caller"],
  },
  async (): Promise<SampleEngineResult & { rowsDeleted: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.execute<{ record_id: string; kind: string }[]>(
          `SELECT record_id, kind FROM sample_records WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", a.tenantID)],
        ),
      );
      const counts: Record<string, number> = {};
      if (!rows.length) return { counts, rowsDeleted: 0 };
      for (const r of rows) {
        const k = PLURAL[r.kind] ?? r.kind;
        counts[k] = (counts[k] ?? 0) + 1;
      }
      const req = { tenantId: a.tenantID, ids: rows.map((r) => r.record_id), protect: [a.userID] };
      // Idempotent and tolerant: a purge deletes only rows that still reference a registered id, so
      // running it twice (or after a half-finished seed) is a no-op for what is already gone, and a
      // service that fails is reported by name after the rest ran — the registry stays until every
      // service finished, so the next run picks up where this one stopped.
      const failures: string[] = [];
      const run = async <T>(name: string, f: () => Promise<T>): Promise<T | null> => {
        try {
          return await f();
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          logError("tenancy: sample purge failed", { service: name, error: msg.slice(0, 300) });
          failures.push(name);
          return null;
        }
      };
      // Dry run everywhere first: a record the academy added under the sample data (a real team
      // under "Sample branch", a real athlete on a sample plan) refuses removal before any delete.
      const conflicts: string[] = [];
      const checks = await mapLimit(SERVICES, DEMO_RPC_LIMIT, (s) =>
        run(s.name, () => s.purgeSample({ ...req, check: true })),
      );
      SERVICES.forEach((s, i) =>
        checks[i]?.conflicts.forEach((c) => conflicts.push(`${s.name}.${c}`)),
      );
      const own = await run("tenancy", () =>
        purgeSampleRows("tenancy", orm, { ...req, check: true }),
      );
      own?.conflicts.forEach((c) => conflicts.push(`tenancy.${c}`));
      // Without the full picture nothing is deleted.
      if (failures.length)
        throw APIError.unavailable(
          `Sample data couldn't be checked for removal (${failures.join(", ")}). Try again in a minute.`,
        );
      if (conflicts.length) {
        info("tenancy: sample removal refused", { conflicts: conflicts.slice(0, 50) });
        throw withCode(
          APIError.failedPrecondition(
            "Records you added use the sample data (a team under the sample branch, an athlete on a sample team or plan). Move or delete them first, then remove the sample data.",
          ).withDetails({ conflicts: conflicts.length }),
          "tenancy_records_you_added_use_sample_data",
        );
      }
      let rowsDeleted = 0;
      // Dependants first; tenancy's own rows (the scope nodes, the registry) last.
      const purged = await mapLimit(SERVICES, DEMO_RPC_LIMIT, (s) =>
        run(s.name, () => s.purgeSample(req)),
      );
      for (const r of purged) rowsDeleted += r?.deleted ?? 0;
      if (failures.length)
        throw APIError.unavailable(
          `Sample data removal didn't finish (${failures.join(", ")}). It is safe to try again.`,
        );
      rowsDeleted += (await purgeSampleRows("tenancy", orm, req)).deleted;
      // The registry's own rows reference the ids, so the purge took them; make sure.
      await withTenant(orm, a, (em) =>
        em.execute(`DELETE FROM sample_records WHERE tenant_id = ?::uuid`, [
          fromPublicId("tenant", a.tenantID),
        ]),
      );
      info("tenancy: sample data removed", { counts, rowsDeleted });
      return { counts, rowsDeleted };
    }),
);
