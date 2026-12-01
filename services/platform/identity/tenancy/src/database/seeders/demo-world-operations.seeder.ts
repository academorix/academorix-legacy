import {
  attendance,
  calendar_sync,
  competitions as competition,
  facilities,
  people,
  scheduling,
  tenancy,
} from "~encore/clients";

import {
  downtown as downtownShape,
  marina as marinaShape,
  type VenueModel,
} from "@academorix/venue-geometry";

import { DEMO_RESOURCES, demoResourceOf, demoVenueOf } from "#lib/seed/demo-world";
import { DEMO_RPC_LIMIT, mapLimit } from "#lib/seed/map-limit";
import type { SessionDraftWire } from "../../../../../../academorix/operations/scheduling/src/modules/scheduling/functions/wire.function";
import { blockRunner, type DemoAreaSeed } from "./demo-world-context.seeder";
import type { TeamSnapshotV1 } from "../../infra/topics";

/*
 * Demo world — operations area (tenancy/demo-run.ts runs it for Elite after the tenancy seed).
 *
 * Everything goes through the owners' endpoints (`~encore/clients`) as the person who would do
 * it, so the real permissions, events and audit apply:
 *
 *   scheduling  resources (pitches, courts, pool) · the season calendar + a holiday · a recurring
 *               series · a friendly match · a trial session · past sessions (private demo
 *               writer — createSessions refuses the past) · a coach's calendar feed · private
 *               coaching (coach profile + a booking)
 *   attendance  registers on the past sessions, taken by each team's head coach
 *   facilities  settings · a pitch's profile (hours, price, public booking) · an external hire ·
 *               a maintenance block (both feed scheduling's facility slots)
 *   people      CRM leads + activities · a trial booked for a lead · a public registration · a
 *               waitlist entry with an offer · a transfer between squads · a status change
 *   calendar-sync  a sandbox calendar link for a coach (private demo writer — no OAuth, no
 *               token) with busy times (→ scheduling busy blocks) and pushed sessions · prefs
 *   attendance  a check-in gate at Downtown, a coach's staff card and a player's QR band
 *               (invented UIDs), the coach's tap at the gate
 *
 * Every block checks whether it is already there first and uses stable idempotency keys, so a
 * second run creates nothing new. Names are invented; contacts are @example.com / +971 50 ….
 */

const DAY = 86_400_000;
/** Elite's zone is Asia/Dubai: UTC+4 all year (no daylight saving). */
const OFFSET = "+04:00";
const OFFSET_MS = 4 * 3_600_000;

/** The academy-local calendar date `days` from now. */
const localDate = (now: Date, days: number) =>
  new Date(now.getTime() + OFFSET_MS + days * DAY).toISOString().slice(0, 10);
/** An instant for an academy-local date + time. */
const at = (date: string, time: string) => new Date(`${date}T${time}:00${OFFSET}`).toISOString();
/** "2026-10-01T17:00" for createSessions' `startLocal`. */
const local = (date: string, time: string) => `${date}T${time}`;
/** ISO weekday (1 = Monday … 7 = Sunday) of an academy-local date. */
const isoWeekday = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** The next academy-local date at least `minDays` ahead that falls on ISO weekday `wd`. */
function nextWeekday(now: Date, wd: number, minDays: number): string {
  for (let d = minDays; d < minDays + 7; d++) {
    const date = localDate(now, d);
    if (isoWeekday(date) === wd) return date;
  }
  return localDate(now, minDays);
}

/** A stable 0..1 per (athlete, session index): the register mix without a PRNG. */
function mark(athleteId: string, i: number): number {
  let h = 2166136261;
  for (const ch of `${athleteId}:${i}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

/** Children of the demo accounts — other scenes rely on them, so no transfer / status change. */
const DEMO_FAMILY = new Set(["Adam", "Layla", "Yousef", "Zain", "Maya"]);

type Snapshot = TeamSnapshotV1;

export const seedOperations: DemoAreaSeed = async (ctx) => {
  const { block, done, failures } = blockRunner(ctx, "operations");
  // Reem, the academy's owner, does the academy-side writes (her name is on leads, broadcasts …).
  const owner = ctx.as("reem@elite.academy", [["owner", ctx.rootPath]]);

  // --- lookups ----------------------------------------------------------------------------------
  const { teams } = await tenancy.structureTeams(owner);
  const team = (name: string): Snapshot => {
    const t = teams.find((x) => x.name === name && x.status === "active");
    if (!t) throw new Error(`no active team "${name}"`);
    return t;
  };
  const { staff } = await tenancy.adminStaff(owner);
  const staffOf = (email: string) => {
    const s = staff.find((x) => x.email.toLowerCase() === email);
    if (!s) throw new Error(`no staff record for ${email}`);
    return s.staff;
  };
  const emailOfUser = (userId: string | null) =>
    staff.find((x) => x.staff.userId === userId)?.email ?? null;
  /** The team's head coach acting on their team (their own login + head_coach there). */
  const headCoach = (t: Snapshot) => {
    const head = t.coaches.find((c) => c.role === "head_coach") ?? t.coaches[0];
    const email = head ? emailOfUser(head.userId) : null;
    if (!head || !email) throw new Error(`${t.name} has no head coach with a login`);
    return { staffId: head.staffId, as: ctx.as(email, [["head_coach", t.scopePath]]) };
  };

  // --- 1. resources + facilities -------------------------------------------------------------
  const resourceIds = new Map<string, string>();
  await block("facilities", async () => {
    const before = await facilities.facilities({}, owner);
    // Branch nodes from the teams' snapshots (facilities only lists branches that have a venue).
    const branch = (name: string) => {
      const b = teams.find((t) => t.branch?.name === name)?.branch;
      if (!b) throw new Error(`no branch "${name}"`);
      return b.scopeId;
    };
    const downtown = branch("Downtown Sports Park");
    const marina = branch("Marina Aquatics Centre");
    // The same spaces the dev seed booked its sessions on (demo-world.ts), found by name.
    const SPACES = DEMO_RESOURCES.map((r) => ({
      key: r.key,
      name: r.name,
      kind: r.kind,
      at: r.branch === "scp_marina" ? marina : downtown,
      cap: r.capacity,
      sport: r.sport,
    }));
    const known = (await scheduling.resources({}, owner)).items;
    let made = 0;
    for (const s of SPACES) {
      const have =
        known.find((r) => r.name === s.name && r.branchScopeId === s.at)?.id ??
        before.facilities.find(
          (f) => f.resource.name === s.name && f.resource.branchScopeId === s.at,
        )?.resource.id;
      if (have) {
        resourceIds.set(s.key, have);
        continue;
      }
      const r = await scheduling.saveResource(
        {
          idempotencyKey: ctx.key("ops-resource", s.key),
          kind: s.kind,
          name: s.name,
          branchScopeId: s.at,
          capacity: s.cap,
          shared: false,
          sportKeys: [s.sport],
        },
        owner,
      );
      resourceIds.set(s.key, r.id);
      made++;
    }

    // Billing settings (keep the academy's currency) — the switch for family booking.
    await facilities.setFacilitySettings(
      {
        idempotencyKey: ctx.key("ops-facility-settings"),
        publicBookingEnabled: true,
        currency: before.settings.currency,
      },
      owner,
    );

    // Pitch 1's profile: hours, hourly price and public booking rules.
    const view = await facilities.facilities({ branchScopeId: downtown }, owner);
    const pitch1 = view.facilities.find((f) => f.resource.id === resourceIds.get("pitch-1"));
    if (pitch1 && pitch1.profile.version === 0)
      await facilities.updateFacility(
        {
          idempotencyKey: ctx.key("ops-facility-profile", "pitch-1"),
          resourceId: pitch1.resource.id,
          version: 0,
          openingHours: Array.from({ length: 7 }, () => [{ open: "06:00", close: "23:00" }]),
          pricing: {
            currency: view.settings.currency,
            hourlyMinor: 25_000,
            peakHourlyMinor: null,
            peak: [],
          },
          publicBooking: {
            enabled: true,
            slotMinutes: 60,
            minMinutes: 60,
            maxMinutes: 120,
            horizonDays: 30,
            cancelHours: 24,
          },
          notes: "Floodlit 7-a-side, 3G turf. Changing rooms next to the clubhouse.",
        },
        owner,
      );

    // An external hire of Pitch 2 next week (→ scheduling's facility slots).
    const hireDay = localDate(ctx.now, 5);
    const bookings = await facilities.facilityBookings(
      { from: ctx.now.toISOString(), to: new Date(ctx.now.getTime() + 60 * DAY).toISOString() },
      owner,
    );
    const pitch2 = resourceIds.get("pitch-2");
    if (pitch2 && !bookings.items.some((b) => b.title === "Corporate five-a-side league"))
      await facilities.createFacilityBooking(
        {
          idempotencyKey: ctx.key("ops-facility-hire", "pitch-2"),
          acknowledgeWarnings: true,
          resourceId: pitch2,
          kind: "hire",
          title: "Corporate five-a-side league",
          start: at(hireDay, "20:00"),
          end: at(hireDay, "21:30"),
          headcount: 14,
          customer: {
            kind: "external",
            name: "Gulf Logistics FC",
            email: "bookings@example.com",
            phone: "+971 50 123 4567",
          },
        },
        owner,
      );

    // Court 1 closed for resurfacing one morning (→ scheduling's facility slots).
    const court = resourceIds.get("court-1");
    const courtView = view.facilities.find((f) => f.resource.id === court);
    // A Tuesday morning, clear of the Saturday match play that uses the court.
    const blockDay = nextWeekday(ctx.now, 2, 7);
    if (court && !courtView?.blocks.some((b) => b.kind === "maintenance"))
      await facilities.addFacilityBlock(
        {
          idempotencyKey: ctx.key("ops-facility-block", "court-1"),
          resourceId: court,
          kind: "maintenance",
          reason: "Resurfacing and line repainting",
          start: at(blockDay, "06:00"),
          end: at(blockDay, "12:00"),
        },
        owner,
      );
    return `${made} spaces, facility profile/settings/hire/block`;
  });

  // --- 1b. venue shapes (Venue in 3D, ADR 0058) ----------------------------------------------------
  // Two venue resources with the demo spaces under them, each with a published shape drawn from the
  // package's samples and linked to those spaces. Court 2 stays unplaced on purpose (D8: "not placed yet").
  await block("venue-shapes", async () => {
    const branchOf = (name: string) => teams.find((t) => t.branch?.name === name)?.branch?.scopeId;
    const plans: {
      venue: string;
      branch: string | undefined;
      model: VenueModel;
      links: Record<string, string>;
      /** The venue's place on the map (the same coordinates as its branch in platform/service-kit/seed/demo-world.ts). */
      location: { lat: number; lng: number };
    }[] = [
      {
        venue: "Downtown Sports Park",
        branch: branchOf("Downtown Sports Park"),
        model: downtownShape,
        links: { "pitch-1": "pitch-1", "pitch-2": "pitch-2", "court-1": "court-t" },
        location: { lat: 25.1795, lng: 55.2364 },
      },
      {
        venue: "Marina Aquatics Centre",
        branch: branchOf("Marina Aquatics Centre"),
        model: marinaShape,
        links: { "pool-25": "pool" },
        location: { lat: 25.0784, lng: 55.1391 },
      },
    ];
    let published = 0;
    for (const plan of plans) {
      if (!plan.branch) continue;
      const known = (await scheduling.resources({}, owner)).items;
      let venue = known.find(
        (r) => r.kind === "venue" && r.name === plan.venue && r.branchScopeId === plan.branch,
      );
      venue ??= await scheduling.saveResource(
        {
          idempotencyKey: ctx.key("ops-venue", plan.venue),
          kind: "venue",
          name: plan.venue,
          branchScopeId: plan.branch,
          shared: false,
          location: plan.location,
        },
        owner,
      );
      // A venue made by an earlier run has no place on the map yet (Schedule → Map says "No locations to show").
      if (!venue.location)
        venue = await scheduling.saveResource(
          {
            idempotencyKey: ctx.key("ops-venue-location", plan.venue),
            id: venue.id,
            kind: "venue",
            name: venue.name,
            branchScopeId: plan.branch,
            location: plan.location,
          },
          owner,
        );
      const links: Record<string, string> = {};
      for (const [resourceKey, shapeId] of Object.entries(plan.links)) {
        const id = resourceIds.get(resourceKey);
        const r =
          known.find((x) => x.id === id) ??
          (await scheduling.resources({}, owner)).items.find((x) => x.id === id);
        if (!r) continue;
        if (r.parentId !== venue.id)
          await scheduling.saveResource(
            {
              idempotencyKey: ctx.key("ops-venue-parent", resourceKey),
              id: r.id,
              kind: r.kind,
              name: r.name,
              branchScopeId: r.branchScopeId,
              parentId: venue.id,
              capacity: r.capacity,
              shared: r.shared,
              sportKeys: r.sportKeys,
            },
            owner,
          );
        links[shapeId] = r.id;
      }
      const now = await facilities.venueModel({ venueId: venue.id }, owner);
      if (now.status === "published") continue;
      const model: VenueModel = {
        ...plan.model,
        spaces: plan.model.spaces.map((s) =>
          links[s.id] ? { ...s, resourceId: links[s.id]! } : s,
        ),
      };
      const draft = await facilities.saveVenueDraft(
        {
          idempotencyKey: ctx.key("ops-venue-draft", plan.venue),
          venueId: venue.id,
          draftVersion: now.draftVersion,
          model,
        },
        owner,
      );
      await facilities.publishVenue(
        {
          idempotencyKey: ctx.key("ops-venue-publish", plan.venue),
          venueId: venue.id,
          draftVersion: draft.draftVersion,
          note: "Drawn by the demo seed",
        },
        owner,
      );
      published++;
    }
    return `${published} venue shapes published`;
  });

  // --- 2. the season calendar ------------------------------------------------------------------
  await block("calendar", async () => {
    const cur = await scheduling.scheduleCalendar(owner);
    if (cur.season) return null;
    const y = ctx.now.getUTCMonth() >= 7 ? ctx.now.getUTCFullYear() : ctx.now.getUTCFullYear() - 1;
    await scheduling.setScheduleCalendar(
      {
        idempotencyKey: ctx.key("ops-calendar"),
        timeZone: "Asia/Dubai",
        season: {
          seasonId: null,
          name: `${y}/${String(y + 1).slice(2)} season`,
          // The academic season, widened so it always covers the demo world's sessions.
          startsOn: [`${y}-08-01`, localDate(ctx.now, -60)].sort()[0]!,
          endsOn: [`${y + 1}-06-30`, localDate(ctx.now, 270)].sort()[1]!,
        },
        breaks: [
          {
            id: "brk_national_day",
            kind: "public_holiday",
            name: "UAE National Day",
            startsOn: `${y}-12-02`,
            endsOn: `${y}-12-03`,
            closed: false,
          },
          {
            id: "brk_winter",
            kind: "term_break",
            name: "Winter break",
            startsOn: `${y}-12-21`,
            endsOn: `${y + 1}-01-03`,
            closed: false,
          },
        ],
      },
      owner,
    );
    return "season calendar";
  });

  // --- 3. upcoming sessions: a recurring series, a friendly match, a trial ------------------
  const upcoming = async (teamId: string, title: string) =>
    (
      await scheduling.events(
        {
          // The schedule API answers at most 93 days per request.
          from: new Date(ctx.now.getTime() - 14 * DAY).toISOString(),
          to: new Date(ctx.now.getTime() + 78 * DAY).toISOString(),
          teamId,
        },
        owner,
      )
    ).items
      .map((x) => x.event)
      .filter((e) => e.title === title && e.status !== "cancelled");
  const rsvp = {
    required: true,
    opensDaysBefore: 7,
    closesHoursBefore: 2,
    reminderHoursBefore: 24,
  };

  let seriesEventIds: string[] = [];
  type Draft = SessionDraftWire;
  /** Create at the first candidate start the conflict engine doesn't block (coach / space). */
  const createAtFirstFree = async (
    key: string,
    draft: Omit<Draft, "startLocal">,
    starts: string[],
  ) => {
    for (const startLocal of starts) {
      const p = await scheduling.previewSessionDraft({ ...draft, startLocal }, owner);
      if (p.invalid || p.scheduled === 0 || p.blocked > 0) continue;
      return scheduling.createSessions(
        { ...draft, startLocal, idempotencyKey: key, acknowledgeWarnings: true },
        owner,
      );
    }
    throw new Error(`no free slot for "${draft.title}"`);
  };
  await block("series", async () => {
    const tennis = team("Junior Tennis Group");
    const title = "Saturday match play";
    const have = await upcoming(tennis.teamId, title);
    if (have.length) {
      seriesEventIds = have.map((e) => e.id);
      return null;
    }
    const r = await createAtFirstFree(
      ctx.key("ops-series", "tennis-saturday"),
      {
        teamId: tennis.teamId,
        kind: "training",
        title,
        durationMinutes: 90,
        resourceIds: resourceIds.get("court-1") ? [resourceIds.get("court-1")!] : [],
        coachStaffIds: tennis.coaches.map((c) => c.staffId),
        recurrence: { frequency: "weekly", interval: 1, weekdays: ["SA"], until: null, count: 8 },
        skipBreaks: true,
        rsvp,
        notes: "Weekly singles and doubles match play. Bring water and a spare racket grip.",
      },
      ["09:30", "07:30", "11:30", "15:00"].map((t) => local(nextWeekday(ctx.now, 6, 2), t)),
    );
    seriesEventIds = r.eventIds;
    return `series of ${r.eventIds.length}`;
  });

  await block("match", async () => {
    const girls = team("U12 Girls");
    const title = "Friendly vs Marina Stars U12";
    if ((await upcoming(girls.teamId, title)).length) return null;
    await createAtFirstFree(
      ctx.key("ops-match", "u12g-friendly"),
      {
        teamId: girls.teamId,
        kind: "match",
        title,
        durationMinutes: 90,
        resourceIds: resourceIds.get("pitch-1") ? [resourceIds.get("pitch-1")!] : [],
        coachStaffIds: girls.coaches.map((c) => c.staffId),
        recurrence: null,
        skipBreaks: false,
        rsvp,
        notes: "Home friendly. Meet 45 minutes before kick-off in full kit.",
      },
      [6, 8, 13].flatMap((d) =>
        ["16:00", "10:00"].map((t) => local(nextWeekday(ctx.now, 7, d), t)),
      ),
    );
    return "friendly match";
  });

  let trialSessionId: string | null = null;
  await block("trial session", async () => {
    const u10 = team("U10 Boys");
    const title = "Open trial · U10 football";
    const have = await upcoming(u10.teamId, title);
    if (have[0]) {
      trialSessionId = have[0].id;
      return null;
    }
    const r = await createAtFirstFree(
      ctx.key("ops-trial-session", "u10"),
      {
        teamId: u10.teamId,
        kind: "trial",
        title,
        durationMinutes: 60,
        resourceIds: resourceIds.get("pitch-2") ? [resourceIds.get("pitch-2")!] : [],
        coachStaffIds: u10.coaches.map((c) => c.staffId),
        recurrence: null,
        skipBreaks: false,
        rsvp: { required: false, opensDaysBefore: 7, closesHoursBefore: 0, reminderHoursBefore: 0 },
        notes: "Open trial for new U10 players. Boots and shin pads, please.",
      },
      [6, 7, 8].flatMap((d) => ["18:30", "16:00"].map((t) => local(localDate(ctx.now, d), t))),
    );
    trialSessionId = r.eventIds[0] ?? null;
    return "trial session";
  });

  // --- 4. past sessions + registers ----------------------------------------------------------
  // Eight weeks of history (spec 050: the journeys' progress screens), session for session the demo world's weekly timetable (demo-world.ts:
  // real titles, each squad's own space), every register taken by the team's head coach with a
  // realistic present / late / absent / excused mix, so attendance rates, streaks and charts
  // have data. All submitted except the U12 Girls' latest: a draft the coach still has to finish.
  // ACA-2157: the ~92 registers (three calls each) went one after the other and reached the
  // block's 120 s cap on a slower runner. Each register is its own session, idempotency key and
  // mark mix, so they now go DEMO_RPC_LIMIT wide (2 on a serving instance, 8 in the CI seed job),
  // like the seed's other fan-outs; the data written is the same.
  let registers = 0;
  await block("past sessions", async () => {
    const world = ctx.world;
    const from = ctx.now.getTime() - 56 * DAY;
    // Up to yesterday: today's sessions are the dev seed's (booked ahead), and a session that
    // ends between two runs mustn't turn into a second, "past" copy on the rerun.
    const until = Date.parse(at(localDate(ctx.now, 0), "00:00"));
    const spaces = (await scheduling.resources({}, owner)).items;
    const spaceId = (seedTeamId: string) => {
      const r = demoResourceOf(seedTeamId);
      const id = r ? (resourceIds.get(r.key) ?? spaces.find((x) => x.name === r.name)?.id) : null;
      return id ? [id] : [];
    };
    const withHistory = world.teams.flatMap((wt) => {
      const past = world.events.filter(
        (e) =>
          e.teamId === wt.id &&
          e.status !== "cancelled" &&
          Date.parse(e.startsAt) >= from &&
          Date.parse(e.endsAt) < until,
      );
      return past.length ? [{ wt, past }] : [];
    });
    // One writer call per team (each its own transaction); the results keep the teams' order.
    const created = await mapLimit(withHistory, DEMO_RPC_LIMIT, async ({ wt, past }) => {
      const t = team(wt.name);
      const coach = headCoach(t);
      const { eventIds } = await scheduling.seedDemoPastSessions({
        tenantId: ctx.tenantId,
        sessions: past.map((e) => ({
          teamId: t.teamId,
          kind: e.kind === "match" ? "match" : "training",
          title: e.title,
          startsAt: e.startsAt,
          durationMinutes: Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000),
          coachStaffIds: t.coaches.map((c) => c.staffId),
          resourceIds: spaceId(wt.id),
          venue: demoVenueOf(wt.id),
          notes: e.notes,
        })),
      });
      // `i` is the session's index within its team: it picks the mark mix, as before.
      return eventIds.map((eventId, i) => ({
        eventId,
        i,
        coach,
        draft: wt.id === "tea_u12g" && i === eventIds.length - 1,
      }));
    });
    const sessions = created.reduce((n, rows) => n + rows.length, 0);
    await mapLimit(created.flat(), DEMO_RPC_LIMIT, async ({ eventId, i, coach, draft }) => {
      const sheet = await attendance.attendance({ eventId }, coach.as);
      if (sheet.version > 0) return;
      const { roster } = await scheduling.sessionInfo({ eventId }, owner);
      if (!roster.length) return;
      await attendance.saveAttendance(
        {
          idempotencyKey: ctx.key("ops-register", eventId),
          eventId,
          version: 0,
          submit: !draft,
          marks: roster.map((r) => {
            const x = mark(r.athleteId, i);
            if (x < 0.8) return { athleteId: r.athleteId, status: "present", note: null };
            if (x < 0.89)
              return {
                athleteId: r.athleteId,
                status: "late",
                minutesLate: 5 + Math.round(x * 10),
                note: "Traffic",
              };
            if (x < 0.95) return { athleteId: r.athleteId, status: "absent", note: null };
            return { athleteId: r.athleteId, status: "excused", note: "School trip" };
          }),
        },
        // Back-dated history: past `attendance.closeAfterHours` only a manager may write a register.
        owner,
      );
      registers++;
    });
    return `${sessions} past sessions, ${registers} registers`;
  });

  // --- 5. CRM: leads, activities, a trial booking -------------------------------------------
  await block("leads", async () => {
    const board = await people.leadBoard({}, owner);
    const known = new Set(
      board.leads.flatMap((l) => [l.contact.email ?? "", l.contact.phone ?? ""]).filter(Boolean),
    );
    const sara = ctx.userId("sara@elite.academy");
    const LEADS = [
      {
        key: "website-saleh",
        source: "website",
        sourceDetail: null,
        referredByUserId: null,
        contact: {
          firstName: "Fatima",
          lastName: "Saleh",
          email: "fatima.saleh@example.com",
          phone: "+971 50 210 4411",
        },
        child: { firstName: "Ziad", dateOfBirth: `${ctx.now.getUTCFullYear() - 9}-04-18` },
        sportKey: "football",
        activity: { kind: "call", body: "Called mum — keen on the U10 open trial next week." },
        trial: true,
      },
      {
        key: "walkin-nair",
        source: "walk_in",
        sourceDetail: "Asked at the Marina front desk",
        referredByUserId: null,
        contact: { firstName: "Priya", lastName: "Nair", email: null, phone: "+971 50 234 5678" },
        child: { firstName: "Anika", dateOfBirth: `${ctx.now.getUTCFullYear() - 8}-11-02` },
        sportKey: "swimming",
        activity: { kind: "whatsapp", body: "Sent the learn-to-swim timetable and prices." },
        trial: false,
      },
      {
        key: "referral-qureshi",
        source: "referral",
        sourceDetail: "Friend of the Al Mansoori family",
        referredByUserId: sara ?? null,
        contact: {
          firstName: "Hassan",
          lastName: "Qureshi",
          email: "hassan.qureshi@example.com",
          phone: null,
        },
        child: { firstName: "Sami", dateOfBirth: `${ctx.now.getUTCFullYear() - 10}-07-09` },
        sportKey: "tennis",
        activity: { kind: "email", body: "Emailed the junior tennis registration link." },
        trial: false,
      },
      {
        key: "social-petrova",
        source: "social",
        sourceDetail: "Instagram ad — autumn intake",
        referredByUserId: null,
        contact: {
          firstName: "Elena",
          lastName: "Petrova",
          email: "elena.petrova@example.com",
          phone: null,
        },
        child: { firstName: "Mila", dateOfBirth: `${ctx.now.getUTCFullYear() - 11}-02-21` },
        sportKey: "football",
        activity: null,
        trial: false,
      },
    ];
    let made = 0;
    for (const l of LEADS) {
      if (known.has(l.contact.email ?? l.contact.phone ?? "")) continue;
      const lead = await people.createLead(
        {
          idempotencyKey: ctx.key("ops-lead", l.key),
          source: l.source,
          sourceDetail: l.sourceDetail,
          referredByUserId: l.referredByUserId,
          contact: l.contact,
          child: l.child,
          sportKey: l.sportKey,
          marketingConsent: l.source !== "walk_in",
          followUpOn: localDate(ctx.now, 2),
          note: `Interested in ${l.sportKey} for ${l.child.firstName}.`,
        },
        owner,
      );
      made++;
      if (l.activity)
        await people.logLeadActivity(
          {
            idempotencyKey: ctx.key("ops-lead-activity", l.key),
            id: lead.id,
            kind: l.activity.kind,
            body: l.activity.body,
            followUpOn: localDate(ctx.now, 4),
          },
          owner,
        );
      if (l.trial && trialSessionId) {
        // The trial session reaches people's read model through `trial-session-changed`.
        let listed = false;
        for (let i = 0; i < 60 && !listed; i++) {
          const { sessions } = await people.trialSessions(owner);
          listed = sessions.some((s) => s.id === trialSessionId);
          if (!listed) await new Promise((r) => setTimeout(r, 500));
        }
        if (!listed) throw new Error("the trial session never reached people's read model");
        await people.bookTrial(
          {
            idempotencyKey: ctx.key("ops-lead-trial", l.key),
            id: lead.id,
            sessionId: trialSessionId,
          },
          owner,
        );
      }
    }
    return `${made} leads`;
  });

  // --- 6. a public registration (the referred family) ----------------------------------------
  await block("registration", async () => {
    const { registrations } = await people.listRegistrations({}, owner);
    if (registrations.some((r) => r.child.firstName === "Sami" && r.child.lastName === "Qureshi"))
      return null;
    const tennis = team("Junior Tennis Group");
    await people.submitPublicRegistration({
      tenantId: ctx.tenantId,
      idempotencyKey: ctx.key("ops-registration", "qureshi"),
      child: {
        firstName: "Sami",
        lastName: "Qureshi",
        dateOfBirth: `${ctx.now.getUTCFullYear() - 10}-07-09`,
        gender: "male",
        medicalNotes: null,
      },
      guardian: {
        firstName: "Hassan",
        lastName: "Qureshi",
        email: "hassan.qureshi@example.com",
        phone: "+971 50 377 9012",
      },
      sportKey: "tennis",
      preferredTeamId: tennis.teamId,
      marketingConsent: true,
      acceptTerms: true,
      message: "Sami has played for two years at school and would love a weekend group.",
    });
    return "public registration";
  });

  // --- 7. waitlist + an offer ----------------------------------------------------------------
  await block("waitlist", async () => {
    const sara = ctx.userId("sara@elite.academy");
    if (!sara) throw new Error("no sara@ account");
    // Per team: the board without a team answers no teams (reported).
    // Bounded (owner 2026-10-18: ≤4 RPCs in flight), not an unbounded Promise.all.
    const boards = await mapLimit(
      teams.filter((t) => t.status === "active"),
      DEMO_RPC_LIMIT,
      (t) => people.waitlistBoard({ teamId: t.teamId }, owner),
    );
    const board = { teams: boards.flatMap((b) => b.teams) };
    let entry = board.teams
      .flatMap((t) => t.entries)
      .find((e) => e.child.firstName === "Rayan" && e.child.lastName === "Al Mansoori");
    // A team with a free place to offer (the U10s first — Rayan is Adam's younger brother).
    const target =
      board.teams.find((t) => t.team.name === "U10 Boys" && t.free > 0) ??
      board.teams.find((t) => t.team.name === "Junior Tennis Group" && t.free > 0) ??
      board.teams.find((t) => t.team.name === "U10 Boys");
    if (!target) throw new Error("no team for the waitlist");
    const snap = team(target.team.name);
    if (!entry) {
      entry = await people.joinWaitlist(
        {
          idempotencyKey: ctx.key("ops-waitlist", "rayan"),
          teamId: snap.teamId,
          child: {
            firstName: "Rayan",
            lastName: "Al Mansoori",
            dateOfBirth: `${ctx.now.getUTCFullYear() - 9}-01-15`,
          },
          guardianUserId: sara,
          priority: "sibling",
          note: "Adam's younger brother — same training days suit the family.",
        },
        owner,
      );
    }
    if (target.free === 0) return "waitlist entry (no free place to offer)";
    if (entry.status === "waiting")
      await people.sendOffer(
        {
          idempotencyKey: ctx.key("ops-offer", "rayan"),
          entryId: entry.id,
          expiresAt: new Date(ctx.now.getTime() + 3 * DAY).toISOString(),
          ...(snap.plan ? { planId: snap.plan.id } : {}),
        },
        owner,
      );
    return "waitlist entry + offer";
  });

  // --- 8. a transfer between squads + a status change ---------------------------------------
  await block("transfer", async () => {
    const { transfers } = await people.listTransfers({}, owner);
    if (transfers.length) return null;
    const from = team("Advanced Swim Squad");
    const to = team("Riyadh Performance Squad");
    const { roster } = await people.teamRoster({ teamId: from.teamId }, owner);
    const swimmer = roster.filter((r) => !DEMO_FAMILY.has(r.firstName)).at(-1);
    if (!swimmer) throw new Error("no swimmer to transfer");
    const t = await people.requestTransfer(
      {
        idempotencyKey: ctx.key("ops-transfer", "riyadh"),
        enrollmentId: swimmer.enrollmentId,
        toTeamId: to.teamId,
        effectiveOn: localDate(ctx.now, 21),
        reason: "Family relocating to Riyadh after the half-term",
        carryOver: { attributes: true, squadRole: true, jerseyNumber: false },
      },
      owner,
    );
    await people.decideTransfer(
      {
        idempotencyKey: ctx.key("ops-transfer-approve", "riyadh"),
        transferId: t.id,
        decision: "approve",
        note: "Approved — Riyadh coaches briefed.",
      },
      owner,
    );
    return "transfer (approved)";
  });

  await block("status change", async () => {
    const girls = team("U12 Girls");
    const { roster } = await people.teamRoster({ teamId: girls.teamId }, owner);
    // A stable pick (the roster's order isn't): a rerun finds the same athlete's change.
    const a = roster
      .filter((r) => !DEMO_FAMILY.has(r.firstName))
      .sort((x, y) => x.athleteId.localeCompare(y.athleteId))
      .at(-2);
    if (!a) throw new Error("no athlete for a status change");
    const detail = await people.getAthlete({ id: a.athleteId }, owner);
    if (detail.lastStatusChange) return null;
    await people.setAthleteStatus(
      {
        idempotencyKey: ctx.key("ops-status", "suspend"),
        id: a.athleteId,
        action: "suspend",
        reason: "Membership overdue — paused until settled",
      },
      owner,
    );
    await people.setAthleteStatus(
      {
        idempotencyKey: ctx.key("ops-status", "reactivate"),
        id: a.athleteId,
        action: "reactivate",
        reason: "Paid at the front desk",
      },
      owner,
    );
    return "status change";
  });

  // --- 9. a coach's calendar feed + sandbox calendar link ----------------------------------
  await block("calendar feed", async () => {
    const daniel = staffOf("daniel@elite.academy");
    const as = ctx.as("daniel@elite.academy", [["coach", team("U12 Girls").scopePath]]);
    const { feeds } = await scheduling.calendarFeeds(as);
    if (feeds.some((f) => !f.revokedAt)) return null;
    await scheduling.createCalendarFeed(
      {
        idempotencyKey: ctx.key("ops-feed", "daniel"),
        owner: { kind: "coach", staffId: daniel.id },
      },
      as,
    );
    return "calendar feed";
  });

  await block("calendar sync", async () => {
    const userId = ctx.userId("daniel@elite.academy");
    if (!userId) throw new Error("no daniel@ account");
    // Lunch-time holds over the next days — times only; the sandbox never sends a title.
    const busy = [1, 2, 4].map((d) => ({
      start: at(localDate(ctx.now, d), "12:30"),
      end: at(localDate(ctx.now, d), "13:30"),
    }));
    await calendar_sync.seedDemoCalendar({
      tenantId: ctx.tenantId,
      userId,
      busy,
      pushedEventIds: seriesEventIds.length
        ? seriesEventIds.slice(0, 3)
        : (await upcoming(team("U12 Girls").teamId, "Friendly vs Marina Stars U12")).map(
            (e) => e.id,
          ),
    });
    await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: ctx.key("ops-calendar-prefs", "daniel"), overlayEnabled: true },
      ctx.as("daniel@elite.academy", [["coach", team("U12 Girls").scopePath]]),
    );
    return "sandbox calendar";
  });

  // --- 10. the Downtown gate: a coach's staff card and a player's band, one tap at the gate ------
  await block("gates", async () => {
    const rows = new Map(
      (await attendance.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (rows.get("gates") && rows.get("access_credentials") && rows.get("checkin_logs"))
      return null;
    const hessa = ctx.as("hessa@elite.academy", [["front_desk", ctx.rootPath]]);
    const u10 = team("U10 Boys");
    if (!u10.branch) throw new Error("U10 Boys has no branch");
    const label = "Main entrance";
    const gate =
      (await attendance.listGates(hessa)).gates.find((g) => g.label === label) ??
      (await attendance.createGate(
        {
          idempotencyKey: ctx.key("ops-gate", "downtown-main"),
          scopeId: u10.branch.scopeId,
          label,
        },
        hessa,
      ));
    const have = (await attendance.listCredentials({}, hessa)).credentials;
    const issue = async (
      key: string,
      uid: string,
      kind: string,
      holderKind: string,
      id: string,
    ) => {
      let c =
        have.find((x) => x.holderId === id && (x.status === "issued" || x.status === "active")) ??
        (await attendance.issueCredential(
          { idempotencyKey: ctx.key("ops-cred", key), uid, kind, holderKind, holderId: id },
          hessa,
        ));
      if (c.status === "issued")
        c = await attendance.activateCredential(
          { idempotencyKey: ctx.key("ops-cred-on", key), id: c.id },
          hessa,
        );
      return c;
    };
    // Invented UIDs (no real band or card behind them).
    const COACH_CARD = "04A1B2C3D4E5F6";
    await issue("omar", COACH_CARD, "nfc", "staff", staffOf("omar@elite.academy").id);
    const adam = (await people.teamRosterEntries({ teamId: u10.teamId }, owner)).entries.find(
      (e) => e.athlete.firstName === "Adam" && e.athlete.lastName === "Al Mansoori",
    );
    if (adam) await issue("adam", "QRELITEADAM0001", "qr", "athlete", adam.athlete.id);
    // The coach taps in on arrival (a staff tap needs no session: checked in).
    if (!rows.get("checkin_logs"))
      await attendance.checkIn(
        { idempotencyKey: ctx.key("ops-checkin", "omar"), uid: COACH_CARD, gateId: gate.id },
        hessa,
      );
    return "gate, credentials, 1 check-in";
  });

  // --- 11. a weekly hire of Pitch 2 (facilities: one booking per Tuesday evening) -------------
  await block("hire series", async () => {
    const pitch2 = resourceIds.get("pitch-2");
    if (!pitch2) throw new Error("Pitch 2 is not known");
    if ((await facilities.facilityHireSeries({}, owner)).items.length) return null;
    await facilities.createFacilityHireSeries(
      {
        idempotencyKey: ctx.key("ops-facility-series", "pitch-2"),
        resourceId: pitch2,
        title: "Gulf Logistics FC — Tuesday training",
        headcount: 14,
        customer: {
          kind: "external",
          name: "Gulf Logistics FC",
          email: "bookings@example.com",
          phone: "+971 50 123 4567",
        },
        rule: {
          weekdays: [2],
          from: "20:30",
          to: "21:30",
          firstDate: localDate(ctx.now, 8),
          lastDate: localDate(ctx.now, 8 + 5 * 7),
          everyWeeks: 1,
        },
        skipClashes: true,
        acknowledgeWarnings: true,
      },
      owner,
    );
    return "weekly pitch hire";
  });

  // --- 12. a ladder for the junior tennis group (competition): a played challenge, an open one --
  await block("tennis ladder", async () => {
    if ((await competition.ladders({}, owner)).ladders.length) return null;
    const tennis = team("Junior Tennis Group");
    const roster = (await people.teamRosterEntries({ teamId: tennis.teamId }, owner)).entries;
    if (roster.length < 5) throw new Error("the tennis group has fewer than five players");
    const created = await competition.createLadder(
      {
        idempotencyKey: ctx.key("ops-ladder", "tennis"),
        name: "Junior tennis ladder",
        sportKey: "tennis",
        athleteIds: roster.slice(0, 6).map((e) => e.athlete.id),
      },
      owner,
    );
    const player = (pos: number) => created.players.find((p) => p.position === pos)!;
    // The third-placed player beats the second in straight sets and takes their place.
    const first = await competition.challengeLadderPlayer(
      {
        idempotencyKey: ctx.key("ops-ladder-challenge", "1"),
        id: created.ladder.id,
        challengerId: player(3).id,
        defenderId: player(2).id,
      },
      owner,
    );
    const open = first.challenges.find((c) => c.status === "open");
    if (!open) throw new Error("the first ladder challenge did not open");
    await competition.enterLadderResult(
      {
        idempotencyKey: ctx.key("ops-ladder-result", "1"),
        challengeId: open.id,
        version: open.version,
        result: {
          kind: "sets",
          sets: [
            { home: 6, away: 3 },
            { home: 6, away: 4 },
          ],
        },
      },
      owner,
    );
    // The fifth challenges the fourth: still waiting to be played.
    await competition.challengeLadderPlayer(
      {
        idempotencyKey: ctx.key("ops-ladder-challenge", "2"),
        id: created.ladder.id,
        challengerId: player(5).id,
        defenderId: player(4).id,
      },
      owner,
    );
    return "tennis ladder, 1 played + 1 open challenge";
  });

  if (failures.length) throw new Error(failures.join("; "));
  return `operations: ${done.join(", ") || "already seeded"}`;
};

/**
 * Private coaching (Schedule › Private sessions): Lina's availability, rate and one booking. Its
 * own area after care, because the booking passes safety's vetting gate (row 2.56) and care is
 * the area that records the coaches' credentials.
 */
export const seedPrivateCoaching: DemoAreaSeed = async (ctx) => {
  const owner = ctx.as("reem@elite.academy", [["owner", ctx.rootPath]]);
  const { teams } = await tenancy.structureTeams(owner);
  const swim = teams.find((x) => x.name === "Advanced Swim Squad" && x.status === "active");
  if (!swim) throw new Error('no active team "Advanced Swim Squad"');
  const { staff } = await tenancy.adminStaff(owner);
  const linaStaff = staff.find((x) => x.email.toLowerCase() === "lina@elite.academy");
  if (!linaStaff) throw new Error("no staff record for lina@elite.academy");
  const lina = linaStaff.staff;
  const board = await scheduling.privateSessions(owner);
  if (board.bookings.length) return "private coaching: already seeded";
  const coach = board.coaches.find((c) => c.staffId === lina.id);
  if (!coach?.availability.length)
    await scheduling.savePrivateCoach(
      {
        idempotencyKey: ctx.key("ops-private-coach", "lina"),
        staffId: lina.id,
        availability: [
          { weekday: 3, from: "06:00", to: "08:00" },
          { weekday: 6, from: "07:00", to: "11:00" },
          { weekday: 7, from: "07:00", to: "10:00" },
        ],
        hourlyRate: { amountMinor: 30_000, currency: "AED" },
      },
      owner,
    );
  const { roster } = await people.teamRoster({ teamId: swim.teamId }, owner);
  const swimmer =
    roster.find((r) => r.firstName === "Layla" && r.lastName === "Al Mansoori") ?? roster[0];
  if (!swimmer) throw new Error("no swimmer to book");
  // The first free window among the coach's next Saturday / Sunday / Wednesday mornings.
  const candidates = [6, 7, 3, 6].map((wd, i) =>
    at(nextWeekday(ctx.now, wd, 2 + (i === 3 ? 7 : 0)), wd === 3 ? "06:30" : "07:30"),
  );
  let lastError: unknown = null;
  for (const [i, startsAt] of candidates.entries()) {
    try {
      await scheduling.createPrivateBooking(
        {
          idempotencyKey: ctx.key("ops-private-booking", String(i)),
          staffId: lina.id,
          athleteIds: [swimmer.athleteId],
          startsAt,
          durationMinutes: 60,
          venue: "25m Pool, lane 1",
          note: "Turns and underwater kicks before the regional gala.",
        },
        owner,
      );
      return "private coaching: coach + booking";
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("no free private-session slot");
};
