import type { HttpRoutes } from "./routes";

/* History import for a migrating academy (`HistoryImportApi`, history-import.ts). */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const HISTORY_IMPORT_ROUTES: HttpRoutes = {
  importSessionHistory: {
    service: "scheduling",
    endpoint: "POST /schedule/sessions/history",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.importSessionHistory({
          idempotencyKey: i.idempotencyKey,
          dryRun: i.dryRun,
          ...(i.csv !== undefined ? { csv: i.csv } : {}),
          ...(i.rows ? { rows: i.rows.map((r) => ({ ...r })) } : {}),
        }),
      ),
  },
  importPastMatches: {
    service: "competition",
    endpoint: "POST /competition/matches/past",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.importPastMatches({
          idempotencyKey: i.idempotencyKey,
          dryRun: i.dryRun,
          ...(i.csv !== undefined ? { csv: i.csv } : {}),
          ...(i.rows ? { rows: i.rows.map((r) => ({ ...r })) } : {}),
        }),
      ),
  },
  importAttendanceHistory: {
    service: "attendance",
    endpoint: "POST /attendance/history",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.importAttendanceHistory({
          idempotencyKey: i.idempotencyKey,
          dryRun: i.dryRun,
          ...(i.csv !== undefined ? { csv: i.csv } : {}),
          ...(i.rows ? { rows: i.rows.map((r) => ({ ...r })) } : {}),
        }),
      ),
  },
  sendHeldFamilyInvites: {
    service: "people",
    endpoint: "POST /people/invites/send-held",
    impl: (c) => (i) =>
      wire(
        c.enc.people.sendHeldFamilyInvites({
          idempotencyKey: i.idempotencyKey,
          ...(i.athleteIds ? { athleteIds: [...i.athleteIds] } : {}),
        }),
      ),
  },
  setTeamsSeason: {
    service: "tenancy",
    endpoint: "PUT /tenancy/teams/season",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setTeamsSeason({
          idempotencyKey: i.idempotencyKey,
          teamIds: [...i.teamIds],
          seasonId: i.seasonId,
        }),
      ),
  },
  bulkEditTeams: {
    service: "tenancy",
    endpoint: "PUT /tenancy/teams/bulk-edit",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.bulkEditTeams({
          idempotencyKey: i.idempotencyKey,
          teamIds: [...i.teamIds],
          field: i.field,
          ...(i.headCoachStaffId ? { headCoachStaffId: i.headCoachStaffId } : {}),
          ...(i.ageGroup !== undefined ? { ageGroup: i.ageGroup } : {}),
          ...(i.level !== undefined ? { level: i.level } : {}),
          ...(i.capacity !== undefined ? { capacity: i.capacity } : {}),
        }),
      ),
  },
  startAthleteMembership: {
    service: "commerce",
    endpoint: "POST /commerce/admin/memberships",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.startAthleteMembership({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          planId: i.planId,
          startsOn: i.startsOn,
          ...(i.payerUserId ? { payerUserId: i.payerUserId } : {}),
          ...(i.skipFirstInvoice !== undefined ? { skipFirstInvoice: i.skipFirstInvoice } : {}),
          ...(i.note ? { note: i.note } : {}),
        }),
      ),
  },
};
