/**
 * The fixture adapter's Trials module (Teams › Trials): trial sessions per team and the
 * candidates invited to them — invite → attended / no-show → offer / waitlist / decline →
 * convert into a registration request.
 *
 * Converting goes through the enrollment contract (`submitPublicRegistration`, preferred team
 * = the trial's team); accepting it in Enrollment › Registrations creates the athlete. A coach
 * sees his own teams' trials without guardian contact details, records attendance and the
 * outcome; inviting, scheduling and converting need `leads.manage`. Audited as
 * `trial_booking.saved` (and `registration.submitted` by enrollment on convert).
 */
import {
  ageOn,
  type Gender,
  type Iso,
  type IsoDate,
  type RegistrationId,
  type Team,
  type User,
} from "@academorix/domain";

import { ApiError } from "../errors";
import type {
  TrialCandidateId,
  TrialCandidateView,
  TrialDecision,
  TrialsApi,
  TrialSlotId,
  TrialSlotView,
  TrialCandidateStatus,
} from "../trials";
import { auditSnapshot } from "./audit";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<TrialsApi, keyof TrialsApi>;

interface Slot {
  id: TrialSlotId;
  teamId: string;
  venue: string;
  startsAt: Iso;
  endsAt: Iso;
  capacity: number;
}

interface Candidate {
  id: TrialCandidateId;
  slotId: TrialSlotId;
  child: { firstName: string; lastName: string; dateOfBirth: IsoDate; gender: Gender };
  guardian: { firstName: string; lastName: string; email: string; phone: string | null };
  source: string | null;
  status: TrialCandidateStatus;
  decision: TrialDecision | null;
  note: string | null;
  registrationId: RegistrationId | null;
  invitedAt: Iso;
}

const DAY = 86_400_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function trialsModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const access = pageAccess(world);
  const slots: Slot[] = [];
  const candidates: Candidate[] = [];
  const seq = { tsl: 0, tcd: 0 };

  // --- seed: one recent and one upcoming session per active team, a few candidates each ----
  const at = (days: number, hour: number) => {
    const d = new Date(now().getTime() + days * DAY);
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const activeTeams = () =>
    world.teams.filter(
      (t) =>
        t.status !== "archived" &&
        world.seasons.find((s) => s.id === t.seasonId)?.status === "active",
    );
  const venueOf = (t: Team) =>
    world.branches.find((b) => b.scopeId === t.branchScopeId)?.address ?? "Main venue";
  const addSlot = (t: Team, startsAt: Iso, capacity = 8): Slot => {
    const s: Slot = {
      id: `tsl_${String(++seq.tsl).padStart(3, "0")}`,
      teamId: t.id,
      venue: venueOf(t),
      startsAt,
      endsAt: new Date(Date.parse(startsAt) + 60 * 60_000).toISOString(),
      capacity,
    };
    slots.push(s);
    return s;
  };
  const SEED: readonly [string, string, Gender, string, string][] = [
    ["Yusuf", "Rahman", "male", "Aisha", "Rahman"],
    ["Mila", "Kovac", "female", "Ivana", "Kovac"],
    ["Zaid", "Nasser", "male", "Rania", "Nasser"],
    ["Leila", "Haddad", "female", "Samir", "Haddad"],
    ["Adam", "Weiss", "male", "Clara", "Weiss"],
    ["Sara", "Qasim", "female", "Huda", "Qasim"],
    ["Ben", "Taylor", "male", "Emma", "Taylor"],
    ["Nour", "Saleh", "female", "Omar", "Saleh"],
    ["Rami", "Khoury", "male", "Dalia", "Khoury"],
    ["Hana", "Ito", "female", "Kenji", "Ito"],
    ["Luca", "Romano", "male", "Giulia", "Romano"],
    ["Amira", "Farouk", "female", "Tamer", "Farouk"],
    ["Omar", "Sheikh", "male", "Nadia", "Sheikh"],
    ["Lina", "Mansour", "female", "Karim", "Mansour"],
    ["Theo", "Brooks", "male", "Anna", "Brooks"],
    ["Maya", "Desai", "female", "Ravi", "Desai"],
    ["Idris", "Bakr", "male", "Salma", "Bakr"],
    ["Yara", "Aziz", "female", "Fadi", "Aziz"],
    ["Noah", "Fischer", "male", "Lea", "Fischer"],
    ["Farah", "Jaber", "female", "Walid", "Jaber"],
  ];
  const ageFor = (t: Team) => Number(/\d+/.exec(t.ageGroup)?.[0] ?? 11) - 1;
  let seedIndex = 0;
  const addCandidate = (
    s: Slot,
    t: Team,
    patch: Partial<Pick<Candidate, "status" | "decision" | "note" | "source">> = {},
  ) => {
    const want: Gender | null = /Girls/.test(t.name)
      ? "female"
      : /Boys/.test(t.name)
        ? "male"
        : null;
    let pickIx = seedIndex;
    while (want && SEED[pickIx % SEED.length]![2] !== want) pickIx++;
    const [cf, cl, g, gf, gl] = SEED[pickIx % SEED.length]!;
    seedIndex = pickIx + 1;
    const year = now().getUTCFullYear() - ageFor(t);
    candidates.push({
      id: `tcd_${String(++seq.tcd).padStart(3, "0")}`,
      slotId: s.id,
      child: {
        firstName: cf,
        lastName: cl,
        dateOfBirth: `${year}-0${(seedIndex % 8) + 1}-1${seedIndex % 9}`,
        gender: g,
      },
      guardian: {
        firstName: gf,
        lastName: gl,
        email: `${gf.toLowerCase()}.${gl.toLowerCase()}@example.com`,
        phone: `+971 50 ${String(1000000 + seedIndex * 13579).slice(0, 7)}`,
      },
      source: patch.source ?? (seedIndex % 3 === 0 ? "Referral" : "Website"),
      status: patch.status ?? "invited",
      decision: patch.decision ?? null,
      note: patch.note ?? null,
      registrationId: null,
      invitedAt: new Date(Date.parse(s.startsAt) - 6 * DAY).toISOString(),
    });
  };
  for (const t of activeTeams()) {
    const past = addSlot(t, at(-3, 14));
    const next = addSlot(t, at(4, 14));
    addCandidate(past, t, { status: "attended", decision: "offer", note: "Composed on the ball" });
    addCandidate(past, t, { status: "attended" });
    addCandidate(past, t, { status: "no_show" });
    // Came to the trial, attendance not recorded yet — the board's Invited → Attended move.
    addCandidate(past, t, { source: "Walk-in" });
    addCandidate(next, t);
    addCandidate(next, t, { source: "Open day" });
  }

  // --- views ---------------------------------------------------------------------------------
  const teamOf = (s: Slot) => access.teamOr404(s.teamId);
  const slotView = (s: Slot): TrialSlotView => {
    const t = teamOf(s);
    const mine = candidates.filter((c) => c.slotId === s.id && c.status !== "cancelled");
    return {
      id: s.id,
      teamId: t.id,
      teamName: t.name,
      sportKey: t.sportKey,
      branchName: access.branchName(t.branchScopeId),
      venue: s.venue,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      capacity: s.capacity,
      invited: mine.length,
      attended: mine.filter((c) => c.status === "attended").length,
      past: s.startsAt <= now().toISOString(),
    };
  };
  const canRun = (u: User) => access.isWorkspace(u) && access.can(u, "leads.manage");
  const candidateView = (c: Candidate, u: User): TrialCandidateView => {
    const s = slots.find((x) => x.id === c.slotId)!;
    const t = teamOf(s);
    const coach = access.isCoach(u);
    const started = s.startsAt <= now().toISOString();
    const judge = canRun(u) || (coach && access.coachedTeamIds(u).has(t.id));
    return {
      id: c.id,
      slotId: c.slotId,
      teamId: t.id,
      teamName: t.name,
      startsAt: s.startsAt,
      child: { ...c.child, age: ageOn(c.child.dateOfBirth, now()) },
      guardian: coach
        ? null
        : {
            name: `${c.guardian.firstName} ${c.guardian.lastName}`,
            email: c.guardian.email,
            phone: c.guardian.phone,
          },
      source: c.source,
      status: c.status,
      decision: c.decision,
      note: c.note,
      registrationId: c.registrationId,
      invitedAt: c.invitedAt,
      can: {
        attend: judge && started && c.status !== "cancelled" && !c.registrationId,
        decide: judge && c.status === "attended" && !c.registrationId,
        convert: canRun(u) && c.decision === "offer" && !c.registrationId,
      },
    };
  };

  const visibleSlot = (u: User, id: string): Slot => {
    const scope = access.teamScope(u);
    const s = slots.find((x) => x.id === id);
    if (!s || (scope && !scope.has(s.teamId))) throw new ApiError("not_found", "Trial not found");
    return s;
  };
  const visibleCandidate = (u: User, id: string): Candidate => {
    const c = candidates.find((x) => x.id === id);
    if (!c) throw new ApiError("not_found", "Candidate not found");
    visibleSlot(u, c.slotId);
    return c;
  };
  const audit = (c: Candidate, before: object | null, key: string, reason?: string) => {
    const s = slots.find((x) => x.id === c.slotId)!;
    recordAudit({
      action: "trial_booking.saved",
      target: {
        type: "trial_booking",
        id: c.id,
        label: `${c.child.firstName} ${c.child.lastName} · ${teamOf(s).name}`,
      },
      before,
      after: c,
      reason: reason ?? null,
      idempotencyKey: key,
      scopePath: teamOf(s).scopePath,
    });
  };
  const requireRun = (u: User, what: string) => {
    if (!canRun(u)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };

  const methods: Methods = {
    trialBoard: () =>
      run(() => {
        const u = currentUser();
        const scope = access.teamScope(u);
        const cutoff = new Date(now().getTime() - 30 * DAY).toISOString();
        const mine = slots
          .filter((s) => (!scope || scope.has(s.teamId)) && s.startsAt >= cutoff)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        const ids = new Set(mine.map((s) => s.id as string));
        return {
          slots: mine.map(slotView),
          candidates: candidates
            .filter((c) => ids.has(c.slotId) && c.status !== "cancelled")
            .map((c) => candidateView(c, u)),
          teams: activeTeams()
            .filter((t) => !scope || scope.has(t.id))
            .map((t) => ({
              id: t.id,
              name: t.name,
              sportKey: t.sportKey,
              branchName: access.branchName(t.branchScopeId),
            })),
          can: { invite: canRun(u), schedule: canRun(u) },
        };
      }),

    createTrialSlot: (input) =>
      idempotent("createTrialSlot", input.idempotencyKey, () => {
        const u = currentUser();
        requireRun(u, "schedule trials");
        const t = access.teamOr404(input.teamId);
        if (Number.isNaN(Date.parse(input.startsAt)))
          throw new ApiError("invalid_argument", "Choose a start time", [
            { field: "startsAt", message: "Required" },
          ]);
        if (input.startsAt <= now().toISOString())
          throw new ApiError("invalid_argument", "Trials are scheduled in the future", [
            { field: "startsAt", message: "Pick a future time" },
          ]);
        if (input.durationMinutes < 30 || input.durationMinutes > 180)
          throw new ApiError("invalid_argument", "30 minutes to 3 hours");
        if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 40)
          throw new ApiError("invalid_argument", "Capacity is 1–40", [
            { field: "capacity", message: "1–40" },
          ]);
        const s = addSlot(t, new Date(input.startsAt).toISOString(), input.capacity);
        s.endsAt = new Date(Date.parse(s.startsAt) + input.durationMinutes * 60_000).toISOString();
        if (input.venue?.trim()) s.venue = input.venue.trim();
        recordAudit({
          action: "trial_booking.saved",
          target: { type: "trial_booking", id: s.id, label: `${t.name} trial` },
          after: s,
          reason: "Trial session scheduled",
          idempotencyKey: input.idempotencyKey,
          scopePath: t.scopePath,
        });
        return slotView(s);
      }),

    inviteTrialCandidate: (input) =>
      idempotent("inviteTrialCandidate", input.idempotencyKey, () => {
        const u = currentUser();
        requireRun(u, "invite trialists");
        const s = visibleSlot(u, input.slotId);
        const t = teamOf(s);
        const e: { field: string; message: string }[] = [];
        if (!input.child.firstName.trim())
          e.push({ field: "child.firstName", message: "Required" });
        if (!input.child.lastName.trim()) e.push({ field: "child.lastName", message: "Required" });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.child.dateOfBirth))
          e.push({ field: "child.dateOfBirth", message: "Date of birth (YYYY-MM-DD)" });
        if (!input.guardian.firstName.trim() || !input.guardian.lastName.trim())
          e.push({ field: "guardian", message: "Guardian's name is required" });
        if (!EMAIL.test(input.guardian.email.trim()))
          e.push({ field: "guardian.email", message: "A valid email is required" });
        if (e.length) throw new ApiError("invalid_argument", e[0]!.message, e);
        if (s.startsAt <= now().toISOString())
          throw new ApiError("failed_precondition", "That session has already started");
        const taken = candidates.filter((c) => c.slotId === s.id && c.status !== "cancelled");
        if (taken.length >= s.capacity)
          throw new ApiError("failed_precondition", "That session is full — pick another");
        const dup = taken.find(
          (c) =>
            c.child.firstName.toLowerCase() === input.child.firstName.trim().toLowerCase() &&
            c.child.lastName.toLowerCase() === input.child.lastName.trim().toLowerCase() &&
            c.child.dateOfBirth === input.child.dateOfBirth,
        );
        if (dup) throw new ApiError("failed_precondition", "Already invited to this session");
        const c: Candidate = {
          id: `tcd_${String(++seq.tcd).padStart(3, "0")}`,
          slotId: s.id,
          child: {
            firstName: input.child.firstName.trim(),
            lastName: input.child.lastName.trim(),
            dateOfBirth: input.child.dateOfBirth,
            gender: input.child.gender,
          },
          guardian: {
            firstName: input.guardian.firstName.trim(),
            lastName: input.guardian.lastName.trim(),
            email: input.guardian.email.trim(),
            phone: input.guardian.phone?.trim() || null,
          },
          source: input.source?.trim() || null,
          status: "invited",
          decision: null,
          note: null,
          registrationId: null,
          invitedAt: now().toISOString(),
        };
        candidates.push(c);
        audit(c, null, input.idempotencyKey, `Invited to ${t.name} trial`);
        return candidateView(c, u);
      }),

    recordTrialAttendance: (input) =>
      idempotent("recordTrialAttendance", input.idempotencyKey, () => {
        const u = currentUser();
        const c = visibleCandidate(u, input.candidateId);
        const v = candidateView(c, u);
        if (!v.can.attend) {
          const early = slots.find((s) => s.id === c.slotId)!.startsAt > now().toISOString();
          throw new ApiError(
            early ? "failed_precondition" : "permission_denied",
            early
              ? "Attendance can be recorded once the session starts"
              : "Only the team's coach or the front desk can record this trial",
          );
        }
        const before = auditSnapshot(c);
        c.status = input.attended ? "attended" : "no_show";
        if (!input.attended) c.decision = null;
        audit(c, before, input.idempotencyKey);
        return candidateView(c, u);
      }),

    decideTrialCandidate: (input) =>
      idempotent("decideTrialCandidate", input.idempotencyKey, () => {
        const u = currentUser();
        const c = visibleCandidate(u, input.candidateId);
        if (!candidateView(c, u).can.decide)
          throw new ApiError(
            c.status !== "attended" ? "failed_precondition" : "permission_denied",
            c.status !== "attended"
              ? "Record attendance first — outcomes follow a trial"
              : "Your role can't decide this trial",
          );
        if (input.decision === "decline" && !input.note?.trim())
          throw new ApiError("invalid_argument", "Give the family a reason", [
            { field: "note", message: "Required when declining" },
          ]);
        const before = auditSnapshot(c);
        c.decision = input.decision;
        c.note = input.note?.trim() || c.note;
        audit(c, before, input.idempotencyKey);
        return candidateView(c, u);
      }),

    async convertTrialCandidate(input) {
      const u = currentUser();
      requireRun(u, "convert trialists");
      const c = visibleCandidate(u, input.candidateId);
      if (c.registrationId) return run(() => candidateView(c, u));
      if (c.decision !== "offer")
        throw new ApiError("failed_precondition", "Only an offered candidate can be converted");
      const s = slots.find((x) => x.id === c.slotId)!;
      const t = teamOf(s);
      const r = await ctx.client().submitPublicRegistration({
        idempotencyKey: `trial:${input.idempotencyKey}`,
        tenantId: ctx.world.tenant.id,
        child: { ...c.child },
        guardian: { ...c.guardian },
        sportKey: t.sportKey,
        preferredTeamId: t.id,
        marketingConsent: false,
        acceptTerms: true,
        message: `Offered a place after the ${t.name} trial${c.note ? ` — ${c.note}` : ""}.`,
      });
      return idempotent("convertTrialCandidate", input.idempotencyKey, () => {
        const before = auditSnapshot(c);
        c.registrationId = r.id;
        audit(c, before, input.idempotencyKey, "Converted to a registration request");
        return candidateView(c, u);
      });
    },
  };
  return { methods };
}
