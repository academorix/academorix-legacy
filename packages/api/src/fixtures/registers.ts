/**
 * The fixture adapter's Registers module (Attendance › Registers): one row per session with its
 * register state. Sessions come from `adminEvents` (already scoped: a coach gets his teams), the
 * register from the attendance sheets the drawer writes. Read-only — taking a register stays in
 * the attendance-register drawer (`saveAttendance`, audited there).
 */
import { ApiError } from "../errors";
import type { RegisterRow, RegistersApi, RegisterStatus } from "../registers";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<RegistersApi, keyof RegistersApi>;

const LATE_AFTER_MS = 24 * 3_600_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function registersModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, now, currentUser } = ctx;
  const access = pageAccess(world);

  const methods: Methods = {
    async attendanceRegisters(query) {
      const u = currentUser();
      access.teamScope(u); // console roles only; a coach is scoped by adminEvents below
      if (!ISO_DATE.test(query.from) || !ISO_DATE.test(query.to) || query.from > query.to)
        throw new ApiError("invalid_argument", "Choose a date range");
      const days = (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000;
      if (days > 92) throw new ApiError("invalid_argument", "Pick at most three months");
      const sessions = await ctx.client().adminEvents({
        from: `${query.from}T00:00:00.000Z`,
        to: `${query.to}T23:59:59.999Z`,
        teamId: query.teamId,
      });
      const nowIso = now().toISOString();
      const today = nowIso.slice(0, 10);
      const rows: RegisterRow[] = [];
      for (const s of sessions) {
        const e = s.event;
        if (e.status === "cancelled") continue;
        // Future days have no register yet; today's sessions are open from the morning.
        if (e.startsAt > nowIso && e.startsAt.slice(0, 10) !== today) continue;
        const sheet = world.attendance.get(e.id);
        const dueAt = new Date(Date.parse(e.endsAt) + LATE_AFTER_MS).toISOString();
        const status: RegisterStatus =
          sheet?.state === "confirmed"
            ? "confirmed"
            : sheet?.state === "submitted"
              ? "submitted"
              : dueAt < nowIso
                ? "late"
                : "open";
        if (query.status && query.status !== status) continue;
        const roster = world.enrollments.filter(
          (x) =>
            x.teamId === e.teamId &&
            x.startedOn <= e.startsAt.slice(0, 10) &&
            (x.endedOn === null || x.endedOn >= e.startsAt.slice(0, 10)),
        ).length;
        const marks = sheet?.marks ?? [];
        const submitter = sheet?.submittedBy
          ? (world.staff.find((x) => x.id === sheet.submittedBy)?.displayName ?? null)
          : null;
        rows.push({
          session: s,
          status,
          rosterSize: roster,
          marked: marks.length,
          present: marks.filter((m) => m.status === "present" || m.status === "late").length,
          dueAt,
          submittedAt: sheet?.submittedAt ?? null,
          submittedByName: submitter,
          coachNames: world.assignments
            .filter((a) => a.teamId === e.teamId && a.endedOn === null)
            .map((a) => world.staff.find((x) => x.id === a.staffId)?.displayName ?? "Coach"),
        });
      }
      return rows.sort((a, b) => b.session.event.startsAt.localeCompare(a.session.event.startsAt));
    },
  };
  return { methods };
}
