import type { EventSummary } from "../client";
import type Client from "../generated/encore-client";
import { zoneDay, zoneDayStart, type RegisterRow, type RegisterStatus } from "../academy/registers";
import type { HttpRoutes, RouteContext } from "./routes";

/*
 * BE-2's afternoon slice (2026-09-30): the pilot console's structure, staff, rosters and
 * registers, and the coach's teams. Spread into `HTTP_ROUTES` (routes.ts); wire casts are made
 * honest by `routes-structure.fit.ts` (typecheck) and the contract scenarios.
 *
 *   tenancy   structure, seasons, sports, branches, regions, teams (+ create / edit), staff,
 *             the coach's teams, team detail — services/platform/tenancy/src/modules/tenancy/actions/console.action.ts
 *   iam       staff invites — services/platform/iam/src/modules/staff_invites/actions/invites.action.ts
 *   people    rosters (board, add / edit / end), the team page roster — services/academorix/people/src/modules/enrollment/actions/rosters.action.ts
 *   attendance  register review = scheduling's sessions + attendance's register summaries
 *
 * Next / upcoming sessions are joined from `GET /events` (one call per screen).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

const DAY = 86_400_000;
type EventWire = Awaited<ReturnType<Client["scheduling"]["events"]>>["items"][number];

/** Upcoming (not cancelled) sessions per team, soonest first — the next 30 days. */
async function upcoming(c: RouteContext): Promise<Map<string, EventWire[]>> {
  const now = c.now();
  const r = await c.enc.scheduling
    .events({
      view: "coach",
      from: new Date(now).toISOString(),
      to: new Date(now + 30 * DAY).toISOString(),
    })
    .catch(() => ({ items: [] as EventWire[] }));
  const out = new Map<string, EventWire[]>();
  for (const e of r.items
    .filter((x) => x.event.status !== "cancelled")
    .sort((p, q) => p.event.startsAt.localeCompare(q.event.startsAt))) {
    const list = out.get(e.event.teamId) ?? [];
    list.push(e);
    out.set(e.event.teamId, list);
  }
  return out;
}

const LATE_AFTER_MS = DAY;

export const STRUCTURE_ROUTES: HttpRoutes = {
  // --- structure / seasons / sports / branches ---------------------------------------------
  adminStructure: {
    service: "tenancy",
    endpoint: "GET /tenancy/structure",
    impl: (c) => () => wire(c.enc.tenancy.adminStructure()),
  },
  adminSeasons: {
    service: "tenancy",
    endpoint: "GET /tenancy/seasons",
    impl: (c) => () => wire(c.enc.tenancy.adminSeasons()),
  },
  adminSeason: {
    service: "tenancy",
    endpoint: "GET /tenancy/seasons/:id",
    impl: (c) => (id) => wire(c.enc.tenancy.adminSeason(id)),
  },
  createSeason: {
    service: "tenancy",
    endpoint: "POST /tenancy/seasons",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.createSeason({
          idempotencyKey: i.idempotencyKey,
          ...(i.organizationScopeId ? { organizationScopeId: i.organizationScopeId } : {}),
          name: i.name,
          startsOn: i.startsOn,
          endsOn: i.endsOn,
          ageCutoff: i.ageCutoff,
        }),
      ),
  },
  updateSeasonStatus: {
    service: "tenancy",
    endpoint: "PUT /tenancy/seasons/:seasonId/status",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.updateSeasonStatus(i.seasonId, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
        }),
      ),
  },
  adminRolloverPreview: {
    service: "tenancy",
    endpoint: "GET /tenancy/rollover/preview",
    impl: (c) => (q) =>
      wire(
        c.enc.tenancy.adminRolloverPreview({
          fromSeasonId: q.fromSeasonId,
          toSeasonId: q.toSeasonId,
        }),
      ),
  },
  rolloverSeason: {
    service: "tenancy",
    endpoint: "POST /tenancy/rollover",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.rolloverSeason({
          idempotencyKey: i.idempotencyKey,
          fromSeasonId: i.fromSeasonId,
          toSeasonId: i.toSeasonId,
          ...(i.teamIds ? { teamIds: [...i.teamIds] } : {}),
        }),
      ),
  },
  upsertRegistrationWindow: {
    service: "tenancy",
    endpoint: "POST /tenancy/seasons/:seasonId/windows",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.upsertRegistrationWindow(i.seasonId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.windowId ? { windowId: i.windowId } : {}),
          name: i.name,
          opensAt: i.opensAt,
          closesAt: i.closesAt,
          capacity: i.capacity,
          scope: { ...i.scope },
        }),
      ),
  },
  upsertAgeRule: {
    service: "tenancy",
    endpoint: "POST /tenancy/seasons/:seasonId/age-rules",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.upsertAgeRule(i.seasonId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.ruleId ? { ruleId: i.ruleId } : {}),
          ageGroup: i.ageGroup,
          ...(i.cutoff ? { cutoff: i.cutoff } : {}),
          minAge: i.minAge,
          maxAge: i.maxAge,
        }),
      ),
  },
  adminSports: {
    service: "tenancy",
    endpoint: "GET /tenancy/sports",
    impl: (c) => () => wire(c.enc.tenancy.adminSports()),
  },
  setSportEnabled: {
    service: "tenancy",
    endpoint: "PUT /tenancy/sports/:sportKey/enabled",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setSportEnabled(i.sportKey, {
          idempotencyKey: i.idempotencyKey,
          enabled: i.enabled,
        }),
      ),
  },
  setSportTerminology: {
    service: "tenancy",
    endpoint: "PUT /tenancy/sports/:sportKey/terminology",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setSportTerminology(i.sportKey, {
          idempotencyKey: i.idempotencyKey,
          terminology: { ...i.terminology } as Record<string, string>,
        }),
      ),
  },
  setSportAttributes: {
    service: "tenancy",
    endpoint: "PUT /tenancy/sports/:sportKey/attributes",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setSportAttributes(i.sportKey, {
          idempotencyKey: i.idempotencyKey,
          activeAttributeKeys: [...i.activeAttributeKeys],
        }),
      ),
  },
  customAttributes: {
    service: "structure",
    endpoint: "GET /structure/custom-attributes",
    impl: (c) => (q) => wire(c.enc.structure.listCustomAttributes({ ...q })),
  },
  createCustomAttribute: {
    service: "structure",
    endpoint: "POST /structure/custom-attributes",
    impl: (c) => (i) =>
      wire(
        c.enc.structure.createCustomAttribute({
          ...w(i),
          validation: w(i.validation),
        }),
      ),
  },
  updateCustomAttribute: {
    service: "structure",
    endpoint: "PATCH /structure/custom-attributes/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.structure.updateCustomAttribute(i.id, {
          idempotencyKey: i.idempotencyKey,
          type: i.type,
          label: i.label,
          validation: i.validation && w(i.validation),
        }),
      ),
  },
  archiveCustomAttribute: {
    service: "structure",
    endpoint: "PUT /structure/custom-attributes/:id/archive",
    impl: (c) => (i) =>
      wire(c.enc.structure.archiveCustomAttribute(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  upsertBranch: {
    service: "tenancy",
    endpoint: "POST /tenancy/branches",
    impl: (c) => (i) => wire(c.enc.tenancy.upsertBranch(w(i))),
  },
  applyOnboardingStructure: {
    service: "tenancy",
    endpoint: "POST /tenancy/onboarding/structure",
    impl: (c) => (i) => wire(c.enc.tenancy.applyOnboardingStructure(w(i))),
  },

  // --- regions (the scope level) -------------------------------------------------------------
  adminRegions: {
    service: "tenancy",
    endpoint: "GET /tenancy/regions",
    impl: (c) => () => wire(c.enc.tenancy.adminRegions()),
  },
  saveRegion: {
    service: "tenancy",
    endpoint: "POST /tenancy/scopes (type region)",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.saveScopeNode({
          idempotencyKey: i.idempotencyKey,
          ...(i.id ? { id: i.id } : {}),
          type: "region",
          parentId: i.parentId,
          name: i.name,
        }),
      ),
  },
  moveBranchToRegion: {
    service: "tenancy",
    endpoint: "PUT /tenancy/regions/move",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.moveBranchToRegion({
          idempotencyKey: i.idempotencyKey,
          branchId: i.branchId,
          regionId: i.regionId,
        }),
      ),
  },
  updateRegion: {
    service: "tenancy",
    endpoint: "PATCH /tenancy/regions/:regionId",
    impl: (c) => (i) => {
      const { regionId, ...rest } = i;
      return wire(c.enc.tenancy.updateRegion(regionId, rest));
    },
  },
  saveBillingRegion: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing-regions",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.saveBillingRegion({
          idempotencyKey: i.idempotencyKey,
          ...(i.id ? { id: i.id } : {}),
          name: i.name,
          currency: i.currency,
          locale: i.locale,
          timezone: i.timezone,
          taxBps: i.taxBps,
          countries: [...i.countries],
          ...(i.branchIds ? { branchIds: [...i.branchIds] } : {}),
        }),
      ),
  },
  archiveRegion: {
    service: "tenancy",
    endpoint: "PUT /tenancy/regions/:regionId/archive",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.archiveRegion(i.regionId, { idempotencyKey: i.idempotencyKey })),
  },

  // --- teams + staff ---------------------------------------------------------------------------
  adminTeams: {
    service: "tenancy",
    endpoint: "GET /tenancy/teams + GET /events",
    impl: (c) => async () => {
      const [r, next] = await Promise.all([c.enc.tenancy.adminTeams(), upcoming(c)]);
      return wire(r.teams.map((t) => ({ ...t, nextEvent: next.get(t.team.id)?.[0] ?? null })));
    },
  },
  saveTeam: {
    service: "tenancy",
    endpoint: "POST /tenancy/teams",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.upsertTeam({
          idempotencyKey: i.idempotencyKey,
          ...(i.teamId ? { teamId: i.teamId } : {}),
          branchScopeId: i.branchScopeId,
          seasonId: i.seasonId,
          name: i.name,
          sportKey: i.sportKey,
          ageGroup: i.ageGroup,
          level: i.level,
          capacity: i.capacity,
          ...(i.status ? { status: i.status } : {}),
          coaches: i.coaches.map((x) => ({ staffId: x.staffId, role: x.role })),
          ...(i.namePrefix ? { namePrefix: i.namePrefix } : {}),
        }),
      ),
  },
  namingRules: {
    service: "tenancy",
    endpoint: "GET /tenancy/naming-rules",
    impl: (c) => () => wire(c.enc.tenancy.namingRules()),
  },
  updateNamingRules: {
    service: "tenancy",
    endpoint: "PUT /tenancy/naming-rules",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.updateNamingRules({
          idempotencyKey: i.idempotencyKey,
          team: [...i.team],
          group: [...i.group],
          channel: [...i.channel],
        }),
      ),
  },
  importTeams: {
    service: "tenancy",
    endpoint: "POST /tenancy/teams/import",
    impl: (c) => (i) => wire(c.enc.tenancy.importTeams(w(i))),
  },
  branchStaff: {
    service: "tenancy",
    endpoint: "GET /tenancy/branches/:branchId/staff",
    impl: (c) => (i) => wire(c.enc.tenancy.branchStaff(i.branchScopeId)),
  },
  saveBranchNotes: {
    service: "tenancy",
    endpoint: "PUT /tenancy/branches/:branchId/notes",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.saveBranchNotes(i.branchScopeId, {
          idempotencyKey: i.idempotencyKey,
          notes: i.notes,
        }),
      ),
  },
  setStaffPhoto: {
    service: "tenancy",
    endpoint: "PUT /tenancy/staff/:staffId/photo",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setStaffPhoto(i.staffId, {
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
        }),
      ),
  },
  // staff official photos (2026-11-14) — services/platform/tenancy/src/modules/staff/actions/staff-photos.action.ts
  myStaffPhoto: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/me/photo",
    impl: (c) => () => wire(c.enc.tenancy.myStaffPhoto()),
  },
  submitMyStaffPhoto: {
    service: "tenancy",
    endpoint: "PUT /tenancy/staff/me/photo",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.submitMyStaffPhoto({ idempotencyKey: i.idempotencyKey, fileId: i.fileId }),
      ),
  },
  removeMyStaffPhoto: {
    service: "tenancy",
    endpoint: "DELETE /tenancy/staff/me/photo",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.removeMyStaffPhoto({ idempotencyKey: i.idempotencyKey })),
  },
  // ACA-1473 — services/platform/tenancy/src/modules/staff/actions/staff-photo-reuse.action.ts
  photosElsewhere: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/me/photo/elsewhere",
    impl: (c) => () => wire(c.enc.tenancy.photosElsewhere()),
  },
  reuseMyStaffPhoto: {
    service: "tenancy",
    endpoint: "POST /tenancy/staff/me/photo/reuse",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.reuseMyStaffPhoto({
          idempotencyKey: i.idempotencyKey,
          fromAcademyId: i.fromAcademyId,
          consent: i.consent,
          consentVersion: i.consentVersion,
        }),
      ),
  },
  staffPhotoQueue: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/photos",
    impl: (c) => (i) => wire(c.enc.tenancy.staffPhotoQueue(i?.status ? { status: i.status } : {})),
  },
  reviewStaffPhoto: {
    service: "tenancy",
    endpoint: "POST /tenancy/staff/:staffId/photo/review",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.reviewStaffPhoto(i.staffId, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          pendingFileId: i.pendingFileId,
          ...(i.reason !== undefined ? { reason: i.reason } : {}),
        }),
      ),
  },
  staffAssignments: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/:staffId/assignments",
    impl: (c) => (i) => wire(c.enc.tenancy.staffAssignments(i.staffId)),
  },
  assignStaff: {
    service: "tenancy",
    endpoint: "POST /tenancy/staff/:staffId/assignments",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.assignStaff(i.staffId, {
          idempotencyKey: i.idempotencyKey,
          branchScopeId: i.branchScopeId,
          role: i.role,
          effectiveFrom: i.effectiveFrom,
        }),
      ),
  },
  requestStaffTransfer: {
    service: "tenancy",
    endpoint: "POST /tenancy/staff/:staffId/transfers",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.requestStaffTransfer(i.staffId, {
          idempotencyKey: i.idempotencyKey,
          toBranchScopeId: i.toBranchScopeId,
          role: i.role,
          effectiveOn: i.effectiveOn,
          reason: i.reason,
        }),
      ),
  },
  decideStaffTransfer: {
    service: "tenancy",
    endpoint: "PUT /tenancy/staff-transfers/:transferId/decision",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.decideStaffTransfer(i.transferId, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
  staffTransferInbox: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff-transfers/inbox",
    impl: (c) => () => wire(c.enc.tenancy.staffTransferInbox()),
  },
  staffPhotoLinks: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/photos/links",
    // A GET (it writes nothing, so a read-only academy keeps it): 100 ids per request keeps the
    // query string short; the answers are joined.
    impl: (c) => async (i) => {
      const ids = [...i.userIds];
      const pages = await Promise.all(
        Array.from({ length: Math.ceil(ids.length / 100) }, (_, n) =>
          c.enc.tenancy.staffPhotoLinks({
            userIds: ids.slice(n * 100, n * 100 + 100),
            ...(i.size ? { size: i.size } : {}),
          }),
        ),
      );
      return wire({ links: pages.flatMap((p) => p.links) });
    },
  },
  updateStaff: {
    service: "tenancy",
    endpoint: "PUT /tenancy/staff/:staffId",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.updateStaff(i.staffId, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          title: i.title,
        }),
      ),
  },
  adminStaff: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff",
    impl: (c) => async () => wire((await c.enc.tenancy.adminStaff()).staff),
  },
  myTeams: {
    service: "tenancy",
    endpoint: "GET /tenancy/my-teams + GET /events",
    impl: (c) => async () => {
      const [r, next] = await Promise.all([c.enc.tenancy.myTeams(), upcoming(c)]);
      return wire(r.teams.map((t) => ({ ...t, nextEvent: next.get(t.team.id)?.[0] ?? null })));
    },
  },
  team: {
    service: "tenancy",
    endpoint: "GET /tenancy/teams/:id + GET /people/teams/:id/roster + GET /events",
    impl: (c) => async (id) => {
      const [t, roster, next] = await Promise.all([
        c.enc.tenancy.teamDetail(id),
        c.enc.people.teamRosterEntries(id),
        upcoming(c),
      ]);
      return wire({
        ...t,
        roster: roster.entries,
        upcoming: (next.get(id) ?? []).slice(0, 10),
      });
    },
  },

  // --- staff invites (iam) -----------------------------------------------------------------------
  staffInvites: {
    service: "iam",
    endpoint: "GET /iam/invites",
    impl: (c) => () => wire(c.enc.iam.staffInvites()),
  },
  createStaffInvite: {
    service: "iam",
    endpoint: "POST /iam/invites",
    impl: (c) => (i) =>
      wire(
        c.enc.iam.createStaffInvite({
          idempotencyKey: i.idempotencyKey,
          email: i.email,
          // Optional since onboarding invites by email only; the server treats "" as none.
          name: i.name ?? "",
          role: i.role,
          ...(i.teamIds ? { teamIds: [...i.teamIds] } : {}),
          ...(i.scopeId ? { scopeId: i.scopeId } : {}),
        }),
      ),
  },
  importStaffInvites: {
    service: "iam",
    endpoint: "POST /iam/invites/import",
    impl: (c) => (i) => wire(c.enc.iam.importStaffInvites(w(i))),
  },
  revokeStaffInvite: {
    service: "iam",
    endpoint: "PUT /iam/invites/:inviteId/revoke",
    impl: (c) => (i) =>
      wire(c.enc.iam.revokeStaffInvite(i.inviteId, { idempotencyKey: i.idempotencyKey })),
  },
  // ACA-2144: the pending invite rides in an httpOnly cookie the browser sends itself.
  acceptStaffInvite: {
    service: "iam",
    endpoint: "POST /iam/invites/accept",
    impl: (c) => (i) => wire(c.enc.iam.acceptStaffInvite({ idempotencyKey: i.idempotencyKey })),
  },
  exchangeStaffInvite: {
    service: "iam",
    endpoint: "POST /iam/invites/exchange",
    impl: (c) => async (i) => {
      const r = await c.enc.iam.exchangeStaffInvite(i);
      // Only the academy: the Set-Cookie header is the browser's, never read here.
      return wire({ academy: r.academy });
    },
  },
  pendingStaffInvite: {
    service: "iam",
    endpoint: "GET /iam/invites/pending",
    impl: (c) => () => wire(c.enc.iam.pendingStaffInvite({})),
  },

  // --- rosters (people) ----------------------------------------------------------------------------
  adminRosters: {
    service: "people",
    endpoint: "GET /people/rosters",
    impl: (c) => (q) =>
      wire(c.enc.people.adminRosters(q?.seasonId ? { seasonId: q.seasonId } : {})),
  },
  addToRoster: {
    service: "people",
    endpoint: "POST /people/rosters/entries",
    impl: (c) => (i) => wire(c.enc.people.addToRoster(w(i))),
  },
  updateRosterEntry: {
    service: "people",
    endpoint: "PATCH /people/rosters/entries/:enrollmentId",
    impl: (c) => (i) =>
      wire(
        c.enc.people.updateRosterEntry(i.enrollmentId, {
          idempotencyKey: i.idempotencyKey,
          jerseyNumber: i.jerseyNumber,
          position: i.position,
          squadRole: i.squadRole,
        }),
      ),
  },
  removeFromRoster: {
    service: "people",
    endpoint: "PUT /people/rosters/entries/:enrollmentId/end",
    impl: (c) => (i) =>
      wire(
        c.enc.people.removeFromRoster(i.enrollmentId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },

  // --- register review (scheduling sessions + attendance summaries) ----------------------------
  attendanceRegisters: {
    service: "attendance",
    endpoint: "GET /events + GET /attendance/registers",
    impl: (c) => async (q) => {
      // The days are the academy's when a zone is given (a UTC day turns four hours before a
      // Dubai one, which hid today's sessions late in the evening), else UTC as before.
      const zone = q.zone;
      const dayAfter = (d: string) =>
        new Date(Date.parse(`${d}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
      const fromIso = zone
        ? new Date(zoneDayStart(q.from, zone)).toISOString()
        : `${q.from}T00:00:00.000Z`;
      const toIso = zone
        ? new Date(zoneDayStart(dayAfter(q.to), zone) - 1).toISOString()
        : `${q.to}T23:59:59.999Z`;
      const r = await c.enc.scheduling.events({
        view: "coach",
        from: fromIso,
        to: toIso,
        ...(q.teamId ? { teamId: q.teamId } : {}),
      });
      const nowIso = new Date(c.now()).toISOString();
      const dayOf = (iso: string) => (zone ? zoneDay(Date.parse(iso), zone) : iso.slice(0, 10));
      const today = dayOf(nowIso);
      const sessions = r.items.filter(
        (s) =>
          s.event.status !== "cancelled" &&
          (s.event.startsAt <= nowIso || dayOf(s.event.startsAt) === today),
      );
      const ids = sessions.map((s) => s.event.id);
      const regs = new Map<
        string,
        Awaited<ReturnType<Client["attendance"]["registerSummaries"]>>["registers"][number]
      >();
      for (let i = 0; i < ids.length; i += 100) {
        const page = await c.enc.attendance.registerSummaries({ eventIds: ids.slice(i, i + 100) });
        for (const x of page.registers) regs.set(x.eventId, x);
      }
      const staff = await c.enc.tenancy
        .adminStaff()
        .then((s) => s.staff)
        .catch(() => []);
      const coachesOf = (teamId: string) =>
        staff.filter((x) => x.teams.some((t) => t.id === teamId)).map((x) => x.staff.displayName);
      const byUser = new Map(staff.map((s) => [s.staff.userId, s.staff.displayName]));
      const rows: RegisterRow[] = [];
      for (const s of sessions) {
        const e = s.event;
        const reg = regs.get(e.id);
        const dueAt = new Date(Date.parse(e.endsAt) + LATE_AFTER_MS).toISOString();
        const status: RegisterStatus =
          reg?.state === "confirmed"
            ? "confirmed"
            : reg?.state === "submitted"
              ? "submitted"
              : dueAt < nowIso
                ? "late"
                : "open";
        if (q.status && q.status !== status) continue;
        rows.push({
          session: s as unknown as EventSummary,
          status,
          rosterSize: s.rsvp.total,
          marked: reg?.marked ?? 0,
          present: reg?.present ?? 0,
          dueAt,
          submittedAt: (reg?.submittedAt ?? null) as RegisterRow["submittedAt"],
          submittedByName: reg?.submittedBy ? (byUser.get(reg.submittedBy) ?? null) : null,
          coachNames: coachesOf(e.teamId),
          rejectReason: reg?.state === "draft" ? (reg.rejectReason ?? null) : null,
        });
      }
      return rows.sort((p, q2) =>
        q2.session.event.startsAt.localeCompare(p.session.event.startsAt),
      );
    },
  },

  // --- facilities: the rest of the service's reads / writes (the others are in routes.ts) --------
  facilities: {
    service: "facilities",
    endpoint: "GET /facilities",
    impl: (c) => (q) =>
      wire(c.enc.facilities.facilities(q?.branchScopeId ? { branchScopeId: q.branchScopeId } : {})),
  },
  setFacilitySettings: {
    service: "facilities",
    endpoint: "PUT /facilities/settings",
    impl: (c) => (i) =>
      wire(
        c.enc.facilities.setFacilitySettings({
          idempotencyKey: i.idempotencyKey,
          publicBookingEnabled: i.publicBookingEnabled,
        }),
      ),
  },
  subdivideFacility: {
    service: "facilities",
    endpoint: "POST /facilities/:resourceId/subdivide",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.facilities.subdivideFacility(i.resourceId, {
            idempotencyKey: i.idempotencyKey,
            plan: w(i.plan) as never,
          })
        ).facilities,
      ),
  },
  facilityBookings: {
    service: "facilities",
    endpoint: "GET /facilities/bookings",
    impl: (c) => async (q) => wire((await c.enc.facilities.facilityBookings({ ...q })).items),
  },
  facilityAvailability: {
    service: "facilities",
    endpoint: "GET /facilities/availability",
    impl: (c) => async (q) => wire((await c.enc.facilities.facilityAvailability({ ...q })).slots),
  },
  myFacilityBookings: {
    service: "facilities",
    endpoint: "GET /facilities/my-bookings",
    impl: (c) => async () => wire((await c.enc.facilities.myFacilityBookings()).items),
  },

  // --- the console dashboard (pilot-sized composition over reads that are already http) --------
  /*
   * KPIs from people (active athletes), tenancy (teams, athletes by sport), reports' owner
   * snapshot (attendance 30d; money only with `reports.finance` — zero otherwise) and the
   * schedule (today, pending RSVPs over 14 days). Weekly attendance, monthly revenue and recent
   * payments stay empty until reports serves them (cbc6fc6270:docs/history/REMAINING-TASKS.md 2.20).
   */
  adminOverview: {
    // Switched with the structure reads (tenancy): every read it composes is already on.
    service: "tenancy",
    endpoint: "GET /people/athletes + /tenancy/teams + /reports/snapshot + /events",
    impl: (c) => async () => {
      const now = c.now();
      const [athletes, teams, snap, events] = await Promise.all([
        c.enc.people.listAthletes({ limit: 1, status: "active" }),
        c.enc.tenancy.adminTeams(),
        c.enc.reports.ownerSnapshot(),
        c.enc.scheduling
          .events({
            view: "coach",
            from: new Date(now - 12 * 3_600_000).toISOString(),
            to: new Date(now + 14 * DAY).toISOString(),
          })
          .catch(() => ({ items: [] as EventWire[] })),
      ]);
      const active = teams.teams.filter((t) => t.team.status === "active");
      const bySport = new Map<string, number>();
      for (const t of active)
        bySport.set(t.team.sportKey, (bySport.get(t.team.sportKey) ?? 0) + t.athleteCount);
      const today = new Date(now).toISOString().slice(0, 10);
      const live = events.items.filter((e) => e.event.status !== "cancelled");
      const currency =
        snap.collections?.collectedThisMonth.currency ?? snap.arrears?.total.currency ?? "AED";
      const zero = { amountMinor: 0, currency };
      return wire({
        kpis: {
          activeAthletes: athletes.total,
          activeTeams: active.length,
          attendanceRate30d: snap.attendance.rate30d,
          collectedThisMonth: snap.collections?.collectedThisMonth ?? zero,
          outstanding: snap.arrears?.total ?? zero,
          overdueCount: snap.arrears?.payers ?? 0,
          pendingRsvps: live
            .filter((e) => e.event.startsAt >= new Date(now).toISOString())
            .reduce((n, e) => n + e.rsvp.pending, 0),
          trialists: 0,
        },
        attendanceByWeek: [],
        revenueByMonth: [],
        athletesBySport: [...bySport].map(([sportKey, n]) => ({ sportKey, athletes: n })),
        today: live.filter((e) => e.event.startsAt.slice(0, 10) === today),
        recentPayments: [],
      });
    },
  },
};
