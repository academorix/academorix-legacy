import type {
  AcademyFinding,
  AcademyFindingRow,
  AcademyFindings,
  AcademyLine,
  AcademyPersonRef,
  AcademyRequest,
  AcademyRequestRecord,
  AcademyRequestRow,
  AcademyRequests,
  AcademyRequirementRow,
  AcademySideRequirements,
  AcademySideApi,
  AcademySidePage,
  AcademySideSession,
  AcademyVisit,
  AcademyVisits,
  ActivityItem,
  AuthorityLink,
  AuthorityLinks,
  BadgeView,
  RequirementDetail,
  RequirementGroup,
  ShareDocument,
  ShareFigure,
  ShareOpening,
  ShareRequestRow,
  WhatWeShare,
} from "../contracts/academy-side";
import type { DemoAcademyViewer } from "../contracts/session";
import { ApiError, type ApiFieldError } from "../core/errors";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import { refuseAPerson } from "./academy-notes";
import { PACK, REQUIREMENTS, standardOf, STANDARDS } from "./academies-data";
import {
  ACADEMY_SIDE_KEYS,
  BADGE_CAME_OFF_ON,
  BADGE_SITE_SAVED,
  ELITE_OPENINGS,
  ELITE_REQUIREMENTS,
  ELITE_SHARE,
  ELITE_STAFF,
  FEDERATION_ASKED_ON,
  FINDING_REPLY_MAX,
  REQUEST_ANSWER_MAX,
  REQUEST_ANSWER_MIN,
} from "./academy-side-data";
import {
  ACADEMY_STANDING,
  CHECKLIST,
  LOCAL_NOW,
  LOCAL_TODAY,
  type AcademyKey,
  type OfficialKey,
} from "./base";
import { requirementsWithEvidence } from "./evidence-data";
import {
  correctiveActions,
  PACK_ITEMS,
  PERSON_IN_PHOTO,
  type CorrectiveStanding,
  type StoredCorrectiveEvent,
} from "./field-data";
import { attachFiles, claimFile, fileRef } from "./files";
import { filesOf } from "./files-data";
import { inspectionNumber } from "./inspections";
import {
  allInspections,
  BRANCH_CLOSURES,
  checklistOf,
  hiddenUntilArrival,
  lastInspectionOf,
  VISIT_MINUTES,
} from "./inspections-data";
import { PILOT_SEEDS } from "./onboarding-data";
import { privacyFor } from "./privacy";
import { addDays, initialsOf } from "./reach";
import { idOf, recordOf, requestsOfAcademy, type Req } from "./requests";
import type { FixtureRuntime } from "./runtime";
import type { World } from "./world";

/*
 * ACADEMY SIDE on sample data. The academy is the one the demo is signed in as: no call carries
 * an academy id, a role or a permission. The first sample academy has the boards' own content;
 * the others have what the sample world says of them (their requirements, visits, findings and
 * requests), so every flow can be walked as any of them. Writes change what the officials'
 * screens show: a reply moves a corrective action to `replied`, a shared or refused record
 * moves the request, an accepted link moves the pilot.
 */

const NOW_TIME = LOCAL_NOW.slice(11, 16);
const NOTICE_WORKING_DAYS = 5;
const ANSWER_WORKING_DAYS = 2;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addMinutes = (time: string, minutes: number) => {
  const [h, m] = time.split(":").map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

const notFound = () => new ApiError("not_found", "Not found.");
const field = (name: string, message: string, reason?: string) =>
  new ApiError("invalid_argument", message, [{ field: name, message }], reason);

/* ----------------------------------------------------------------------------- the person */

interface Ctx {
  rt: FixtureRuntime;
  world: World;
  key: AcademyKey;
  role: "owner" | "admin";
}

function ctxOf(rt: FixtureRuntime): Ctx {
  const { academy, role } = rt.state.academySide.viewer;
  return { rt, world: rt.world(), key: academy, role };
}

const staffPerson = (c: Ctx, index: number): AcademyPersonRef => {
  const names = c.world.def.staff[c.key];
  const name = names[Math.min(index, names.length - 1)]!;
  return { name, initials: initialsOf(name.en), picture: c.world.pictureOf(name) };
};

const ownerPerson = (c: Ctx): AcademyPersonRef => {
  const { name, initials } = c.world.def.owners[c.key];
  return { name, initials, picture: c.world.pictureOf(name) };
};

const viewerPerson = (c: Ctx): AcademyPersonRef =>
  c.role === "admin" ? staffPerson(c, ELITE_STAFF.admin) : ownerPerson(c);

const isElite = (c: Ctx) => c.key === "elite";

const requireOwner = (c: Ctx) => {
  if (c.role !== "owner")
    throw new ApiError("permission_denied", "Only the owner can do this.", [], "owner_only");
};

const officeOfOfficial = (world: World, key: OfficialKey) => {
  const ids = world.official(key).officeIds;
  return ids.length
    ? (world.profile.organisation.offices.find((o) => o.id === ids[0])?.name ?? null)
    : null;
};

/* ------------------------------------------------------------------------- requirements */

const SECTION_OF_PILLAR: Record<string, string> = {
  licensing: "licensing",
  people: "people",
  safeguarding: "safeguarding",
  health_safety: "health_safety",
  facilities: "facilities",
};

function eliteRows(c: Ctx): Record<string, AcademyRequirementRow> {
  const e = ELITE_REQUIREMENTS;
  const owner = ownerPerson(c);
  const sara = staffPerson(c, ELITE_STAFF.expiredFirstAid);
  const branch2 =
    c.world.academy(c.key).branches[2]?.name ?? c.world.academy(c.key).branches[0]!.name;
  const insuranceDays = daysBetween(LOCAL_TODAY, e.insuranceEnds);
  return {
    req_first_aid: {
      id: "req_first_aid",
      title: { key: "first_aid_every_coach" },
      detail: {
        key: "valid_of_expired",
        params: { met: 13, of: 14, date: e.expiredOn },
        names: { person: sara.name },
      },
      pillar: "people",
      source: "system_figure",
      due: { kind: "now" },
      state: "needs_you",
      stateNote: { key: "costs_points", params: { points: 2 } },
      action: "add",
    },
    req_premises: {
      id: "req_premises",
      title: { key: "premises_each_branch" },
      detail: {
        key: "sent_by_on",
        params: { date: e.premisesSentOn },
        names: { branch: branch2, by: owner.name },
      },
      pillar: "facilities",
      source: "document",
      due: { kind: "none" },
      state: "in_review",
      stateNote: { key: "about_days", params: { days: ANSWER_WORKING_DAYS } },
      action: "none",
    },
    req_insurance: {
      id: "req_insurance",
      title: { key: "insurance_certificate" },
      detail: {
        key: "public_liability_approved",
        params: { sent: e.sentOn.insurance, ends: e.insuranceEnds },
      },
      pillar: "licensing",
      source: "document",
      due: { kind: "date", date: e.insuranceEnds },
      state: "approved",
      stateNote: { key: "expires_in_days", params: { days: insuranceDays } },
      action: "renew",
    },
    req_credentials: {
      id: "req_credentials",
      title: { key: "staff_credentials" },
      detail: { key: "figures_each_night", params: { met: 11, of: 14 } },
      pillar: "people",
      source: "system_figure",
      due: { kind: "each_night" },
      state: "approved",
      stateNote: { key: "last_sent", params: { time: "02:00" } },
      action: "see_sent",
    },
    req_training_v4: {
      id: "req_training_v4",
      title: { key: "safeguarding_training_yearly" },
      detail: {
        key: "every_year_instead",
        params: { version: e.packV4.version, date: e.packV4.publishedOn },
      },
      pillar: "safeguarding",
      source: "declaration",
      due: { kind: "date", date: e.packV4.graceTo },
      state: "coming",
      stateNote: { key: "after_grace", params: { days: 60 } },
      action: "what_changes",
    },
    req_payments_insurance: {
      id: "req_payments_insurance",
      title: { key: "insurance_certificate" },
      detail: {
        key: "cover_dates",
        params: { from: e.insuranceEnds, to: e.insuranceCopyEnds, date: e.sentOn.payments },
        names: { by: owner.name },
      },
      pillar: null,
      source: "document",
      due: { kind: "done" },
      state: "approved",
      action: "view",
    },
    req_sender: {
      id: "req_sender",
      title: { key: "sender_name" },
      detail: { key: "sender_shown_as", params: { name: "EliteSports" } },
      pillar: null,
      source: "registration",
      due: { kind: "none" },
      state: "in_review",
      stateNote: { key: "about_days", params: { days: 5 } },
      action: "none",
    },
    req_privacy: {
      id: "req_privacy",
      title: { key: "privacy_notice" },
      detail: {
        key: "signed_by_on",
        params: { date: e.sentOn.privacy },
        names: { by: owner.name },
      },
      pillar: null,
      source: "declaration",
      due: { kind: "done" },
      state: "approved",
      action: "view",
    },
  };
}

const SOURCE_OF = {
  system: "system_figure",
  document: "document",
  registry: "registration",
} as const;

function genericRows(c: Ctx): AcademyRequirementRow[] {
  const seed = requirementsWithEvidence(c.rt.state, c.key, REQUIREMENTS[c.key]);
  return seed.open.map((o) => {
    const standard = standardOf(o.standard);
    return {
      id: `req_${o.standard}`,
      title: { key: "generic_standard", params: { standard: o.standard } },
      pillar: standard.pillar,
      source: SOURCE_OF[standard.source as keyof typeof SOURCE_OF] ?? "declaration",
      due: { kind: "none" as const },
      state: o.status === "needs_academy" ? "needs_you" : "in_review",
      stateNote:
        o.status === "in_review"
          ? { key: "about_days", params: { days: ANSWER_WORKING_DAYS } }
          : undefined,
      action: o.status === "needs_academy" ? "add" : "none",
    };
  });
}

/** A row after what was sent from here: it waits for review, with the time it went. */
function withSent(c: Ctx, row: AcademyRequirementRow): AcademyRequirementRow {
  const sent = c.rt.state.academySide.sent[row.id];
  if (!sent) return row;
  return {
    ...row,
    state: "in_review",
    action: "none",
    due: row.due.kind === "date" ? row.due : { kind: "none" },
    stateNote: {
      key: "sent_today",
      params: { time: sent.at.slice(11, 16), reused: sent.reused ? 1 : 0 },
    },
  };
}

function groupOf(
  key: RequirementGroup["key"],
  title: RequirementGroup["title"],
  total: number,
  hidden: number,
  rows: readonly AcademyRequirementRow[],
  summary?: AcademyLine,
): RequirementGroup {
  const counted = rows.filter((r) => r.state !== "coming");
  const needsYou = counted.filter((r) => r.state === "needs_you").length;
  const inReview = counted.filter((r) => r.state === "in_review").length;
  return {
    key,
    title,
    summary,
    total,
    approved: total - needsYou - inReview,
    needsYou,
    inReview,
    rows,
    hiddenApproved: hidden,
  };
}

function requirementsOf(c: Ctx): AcademySideRequirements {
  const groups: RequirementGroup[] = [];
  if (isElite(c)) {
    const all = eliteRows(c);
    const pack = (ids: string[]) => ids.map((id) => withSent(c, all[id]!));
    const authorityRows = pack([
      "req_first_aid",
      "req_premises",
      "req_insurance",
      "req_credentials",
      "req_training_v4",
    ]);
    const total = STANDARDS.length;
    const authority = groupOf(
      "authority",
      c.world.authority.name,
      total,
      ELITE_REQUIREMENTS.hiddenAuthority,
      authorityRows,
    );
    groups.push({
      ...authority,
      summary: {
        key: "authority_pack",
        params: {
          version: PACK.version,
          total,
          approved: authority.approved,
          needsYou: authority.needsYou,
          inReview: authority.inReview,
        },
      },
    });
    groups.push({
      key: "federation",
      title: c.world.def.access.outside.organisation,
      summary: {
        key: "federation_pack",
        params: {
          version: ELITE_REQUIREMENTS.federation.version,
          approved: ELITE_REQUIREMENTS.federation.total,
        },
      },
      total: ELITE_REQUIREMENTS.federation.total,
      approved: ELITE_REQUIREMENTS.federation.total,
      needsYou: 0,
      inReview: 0,
      rows: [],
      hiddenApproved: ELITE_REQUIREMENTS.federation.total,
    });
    groups.push(
      groupOf(
        "payments",
        null,
        ELITE_REQUIREMENTS.payments.total,
        ELITE_REQUIREMENTS.payments.hidden,
        [all.req_payments_insurance!],
      ),
    );
    groups.push({
      key: "safety",
      title: null,
      total: ELITE_REQUIREMENTS.safety.total,
      approved: ELITE_REQUIREMENTS.safety.total,
      needsYou: 0,
      inReview: 0,
      rows: [],
      hiddenApproved: ELITE_REQUIREMENTS.safety.hidden,
    });
    groups.push(
      groupOf("law", c.world.def.academySide.lawGroup.name, ELITE_REQUIREMENTS.law.total, 0, [
        all.req_sender!,
        all.req_privacy!,
      ]),
    );
  } else {
    const rows = genericRows(c).map((r) => withSent(c, r));
    const total = STANDARDS.length;
    const counted = rows.filter((r) => r.state !== "coming");
    const group = groupOf("authority", c.world.authority.name, total, total - counted.length, rows);
    groups.push({
      ...group,
      summary: {
        key: "authority_pack",
        params: {
          version: PACK.version,
          total,
          approved: group.approved,
          needsYou: group.needsYou,
          inReview: group.inReview,
        },
      },
    });
  }
  const sum = (f: (g: RequirementGroup) => number) => groups.reduce((n, g) => n + f(g), 0);
  const coming = groups.reduce((n, g) => n + g.rows.filter((r) => r.state === "coming").length, 0);
  return {
    counts: {
      all: sum((g) => g.total) + coming,
      needsYou: sum((g) => g.needsYou),
      inReview: sum((g) => g.inReview),
      approved: sum((g) => g.approved),
      coming,
    },
    groups,
  };
}

function findRequirement(c: Ctx, id: string): AcademyRequirementRow {
  const row = requirementsOf(c)
    .groups.flatMap((g) => g.rows)
    .find((r) => r.id === id);
  if (!row) throw notFound();
  return row;
}

function detailOf(c: Ctx, id: string): RequirementDetail {
  const row = findRequirement(c, id);
  const e = ELITE_REQUIREMENTS;
  const sent = c.rt.state.academySide.sent[id];
  const base = {
    id,
    title: row.title,
    askedBy: c.world.authority.name,
    answerWithinDays: ANSWER_WORKING_DAYS,
    reuse: null,
  };
  if (id === "req_training_v4")
    return {
      ...base,
      mode: "coming",
      coming: {
        from: e.packV4.from,
        todayEvery: 2,
        fromEvery: 1,
        graceDays: 60,
        graceTo: e.packV4.graceTo,
        staffToRenew: { count: e.staffToRenew.count, of: e.staffToRenew.of, by: e.packV4.graceTo },
        publishedOn: e.packV4.publishedOn,
        version: e.packV4.version,
      },
    };
  if (sent)
    return {
      ...base,
      mode: "in_review",
      currentEnds: id === "req_insurance" ? e.insuranceEnds : undefined,
      sent: {
        at: c.world.at(sent.at),
        fileName: sent.fileName,
        reused: sent.reused,
        ...(sent.fileId ? { fileId: sent.fileId } : {}),
      },
    };
  if (row.state === "in_review") return { ...base, mode: "in_review" };
  // A document that renews is sent again before its copy ends: an approved row with "Renew".
  if (row.state === "approved" && row.action !== "renew") return { ...base, mode: "approved" };
  if (id === "req_insurance") {
    const owner = ownerPerson(c);
    const canReuse = c.role === "owner";
    return {
      ...base,
      mode: "send",
      currentEnds: e.insuranceEnds,
      reuse: canReuse
        ? {
            from: "payments",
            fileName: "insurance-certificate-2027.pdf",
            pages: 2,
            sentOn: e.sentOn.payments,
            sentBy: owner,
            approvedOn: addDays(e.sentOn.payments, 1),
            coverMinor: c.world.def.academySide.coverMinor,
            currency: c.world.profile.fineCurrency,
            validFrom: e.insuranceEnds,
            validTo: e.insuranceCopyEnds,
            activities: c.world.academy(c.key).sports,
            branches: c.world.academy(c.key).branches.map((b) => b.name),
            checks: [
              { key: "insurer", met: true },
              { key: "no_gap", met: true },
              { key: "every_sport", met: true },
              { key: "every_branch", met: true },
            ],
          }
        : null,
      reuseBlocked: canReuse ? undefined : { by: [owner] },
    };
  }
  return { ...base, mode: "send" };
}

/* --------------------------------------------------------------------------- visits */

const TASK_SEEDS = [
  { id: "t1", line: "task_renew_first_aid", assignee: ELITE_STAFF.admin, done: false },
  { id: "t2", line: "task_open_pitches", assignee: ELITE_STAFF.admin, done: true },
  { id: "t3", line: "task_drill_record", assignee: ELITE_STAFF.headCoach, done: true },
  { id: "t4", line: "task_display_approval", assignee: ELITE_STAFF.receptionist, done: false },
] as const;

function visitsOf(c: Ctx): AcademyVisits {
  const { world, key, rt } = c;
  const academy = world.academy(key);
  const team: AcademyPersonRef[] = [
    ownerPerson(c),
    ...[1, 2, 3, 4, 5].map((i) => staffPerson(c, i)),
  ];
  const sectionsOf = (needing: Record<string, number>) =>
    (["licensing", "people", "safeguarding", "health_safety", "facilities"] as const).map(
      (section) => {
        const items = PACK_ITEMS.filter((i) => i.section === section);
        return {
          key: section,
          onFile: items.filter((i) => i.onFile).length,
          of: items.length,
          needsYou: needing[section] ?? 0,
        };
      },
    );
  const needing: Record<string, number> = {};
  for (const g of requirementsOf(c).groups)
    for (const r of g.rows)
      if (r.state === "needs_you" && r.pillar && SECTION_OF_PILLAR[r.pillar])
        needing[SECTION_OF_PILLAR[r.pillar]!] = (needing[SECTION_OF_PILLAR[r.pillar]!] ?? 0) + 1;

  const all = allInspections(rt.state);
  const mine = all.filter(
    (i) =>
      i.academy === key &&
      ["planned", "next", "on_site"].includes(i.status) &&
      i.date >= LOCAL_TODAY &&
      !hiddenUntilArrival(i) &&
      // An unannounced visit is not on the schedule: the academy learns of it on arrival.
      (i.kind !== "unannounced" || i.status === "on_site"),
  );
  const visits = mine.map((i): AcademyVisit => {
    const branch = academy.branches[i.branch] ?? academy.branches[0]!;
    const phase = i.date !== LOCAL_TODAY ? "planned" : i.status === "on_site" ? "arrived" : "today";
    const { items, onFile } = checklistOf(i);
    const confirmedOn = rt.state.academySide.visitsConfirmed[i.id] ?? null;
    const moved = rt.state.academySide.visitsMoved[i.id] ?? null;
    const head = staffPerson(c, ELITE_STAFF.headCoach);
    const seeds = isElite(c) && i.id === "ins_planned_elite" ? TASK_SEEDS : [];
    const tasks = [
      ...seeds.map((s) => ({
        id: s.id,
        line: {
          key: s.line,
          names:
            s.line === "task_renew_first_aid"
              ? { person: staffPerson(c, ELITE_STAFF.expiredFirstAid).name }
              : undefined,
          params:
            s.line === "task_renew_first_aid" ? { date: ELITE_REQUIREMENTS.expiredOn } : undefined,
        } satisfies AcademyLine,
        text: undefined,
        assignee:
          team.find((p) => p.name.en === staffPerson(c, s.assignee).name.en) ??
          staffPerson(c, s.assignee),
        done: s.done,
      })),
      ...(rt.state.academySide.visitTasks[i.id] ?? []).map((t) => ({
        id: t.id,
        line: null,
        text: t.text,
        assignee: team[t.assignee] ?? team[0]!,
        done: false,
      })),
    ].map((t) => ({
      id: t.id,
      line: t.line,
      text: t.text,
      assignee: t.assignee,
      state:
        (rt.state.academySide.taskDone[`${i.id}:${t.id}`] ?? t.done)
          ? ("done" as const)
          : ("open" as const),
    }));
    const closure = BRANCH_CLOSURES.find(
      (b) => b.academy === key && b.branch === i.branch && b.date === i.date,
    );
    const offItems = PACK_ITEMS.filter((p) => !p.onFile);
    return {
      revision: revisionOf(rt.state, `visit:${i.id}`),
      id: i.id,
      number: inspectionNumber(world, i),
      kind: i.kind,
      phase,
      branch: { id: branch.id, name: branch.name, areaId: branch.areaId },
      date: i.date,
      from: i.time,
      to: addMinutes(i.time, VISIT_MINUTES),
      told: i.noticeToAcademy
        ? {
            on: i.plannedAt?.slice(0, 10) ?? addDays(i.date, -7),
            workingDaysBefore: NOTICE_WORKING_DAYS,
            withChecklist: true,
          }
        : null,
      inspector: {
        ...world.officialRef(i.inspector),
        office: officeOfOfficial(world, i.inspector),
      },
      confirmedOn,
      moveAsked: moved,
      meets: [ownerPerson(c), head],
      checklist: {
        items,
        fromRecords: onFile,
        toShow: items - onFile,
        sections: sectionsOf(needing),
      },
      tasks,
      onSite:
        phase === "arrived"
          ? {
              arrivedAt: i.time,
              withInspector: { person: head, checkedInAt: i.time },
              coming: { person: ownerPerson(c), eta: addMinutes(i.time, 30) },
              items: offItems.slice(0, 5).map((p, n) => ({
                key: p.key,
                section: p.section,
                state: n < 2 ? ("seen" as const) : ("next" as const),
              })),
              itemsToShow: items - onFile,
            }
          : null,
      closure: closure
        ? {
            reason: closure.reason,
            to: closure.date,
            freeDays: [addDays(i.date, -2), addDays(i.date, 13), addDays(i.date, 14)],
          }
        : null,
      verify: { phone: world.def.contact.phone, hours: world.def.contact.hours },
      can: {
        confirm: phase === "planned" && confirmedOn === null,
        askToMove: phase === "planned" && moved === null,
        addTask: true,
      },
    };
  });
  return { visits, team };
}

function visitOf(c: Ctx, id: string): AcademyVisit {
  const v = visitsOf(c).visits.find((x) => x.id === id);
  if (!v) throw notFound();
  return v;
}

/* -------------------------------------------------------------------------- findings */

const STATE_OF: Record<CorrectiveStanding["status"], AcademyFindingRow["state"]> = {
  waiting: "needs_reply",
  overdue: "overdue",
  replied: "reply_sent",
  accepted: "closed",
};

function findingRow(c: Ctx, a: CorrectiveStanding): AcademyFindingRow {
  const { world } = c;
  return {
    id: a.id,
    number: `${world.def.refs.corrective}-${a.serial}`,
    severity: a.severity,
    title: a.title,
    standard: a.standard,
    state: STATE_OF[a.status],
    replyBy: a.replyBy,
    daysLeft: daysBetween(LOCAL_TODAY, a.replyBy),
    overdueDays: a.status === "overdue" ? daysBetween(a.replyBy, LOCAL_TODAY) : undefined,
    raisedOn: a.raisedOn,
    inspector: { ...world.officialRef(a.inspector), office: officeOfOfficial(world, a.inspector) },
    photos: a.photos.length,
  };
}

function actionsOf(c: Ctx): CorrectiveStanding[] {
  return correctiveActions(c.rt.state, allInspections(c.rt.state)).filter(
    (a) => a.academy === c.key,
  );
}

function findingOf(c: Ctx, id: string): CorrectiveStanding {
  const a = actionsOf(c).find((x) => x.id === id);
  if (!a) throw notFound();
  return a;
}

function findingDetail(c: Ctx, a: CorrectiveStanding): AcademyFinding {
  const { world, key } = c;
  const row = findingRow(c, a);
  const academy = world.academy(key);
  const visit = a.fromInspection
    ? allInspections(c.rt.state).find((i) => i.id === a.fromInspection)
    : undefined;
  const branch = visit ? (academy.branches[visit.branch]?.name ?? null) : null;
  const academyReply = [...a.events].reverse().find((e) => e.kind === "academy_reply");
  const reply: AcademyFinding["reply"] = academyReply
    ? {
        sentOn: academyReply.on,
        time: academyReply.time,
        text: academyReply.message ?? "",
        line: null,
        files: academyReply.files ?? [],
      }
    : a.repliedOn && a.reply
      ? {
          sentOn: a.repliedOn,
          time: null,
          text: null,
          line: a.reply,
          files: [],
        }
      : null;
  return {
    ...row,
    branch,
    saw: {
      text: a.what ?? null,
      line: null,
      photo: a.photos.length
        ? { by: world.officialRef(a.inspector), at: world.at(`${a.raisedOn}T12:00:00`) }
        : null,
    },
    replyWithinDays: daysBetween(a.raisedOn, a.replyBy),
    reply,
    draft: null,
    maxLength: FINDING_REPLY_MAX,
    can: { reply: (a.status === "waiting" || a.status === "overdue") && c.role === "owner" },
  };
}

/* --------------------------------------------------------------------------- requests */

function requestState(
  r: Req,
  answers: readonly { kind: string }[],
): AcademyRequestRow["state"] | null {
  if (r.status === "awaiting_approval" || r.status === "declined") return null;
  if (r.status === "awaiting_academy")
    return answers.some((a) => a.kind === "question") ? "question" : "waiting";
  if (r.status === "shared") return "shared";
  if (r.status === "refused") return "refused";
  if (r.status === "ended" && answers.some((a) => a.kind === "withdrawn")) return "withdrawn";
  return "ended";
}

function requestRow(c: Ctx, r: Req): AcademyRequestRow | null {
  const { world, rt } = c;
  const answers = rt.state.academySide.requestAnswers[r.serial] ?? [];
  const state = requestState(r, answers);
  if (!state) return null;
  const asker = world.official(r.askedBy);
  const approver = world.official(r.approver);
  return {
    id: idOf(world, r),
    recordKind: r.kind,
    state,
    receivedAt: world.at(r.approvedAt ?? r.askedAt),
    answerBy: r.answerBy ?? null,
    askedBy: {
      ...world.officialRef(r.askedBy),
      role: asker.role,
      office: officeOfOfficial(world, r.askedBy),
    },
    approvedBy: r.approvedAt ? { ...world.officialRef(r.approver), role: approver.role } : null,
    approvedAt: r.approvedAt ? world.at(r.approvedAt) : null,
    scope: {
      kind: r.scope.kind,
      text: r.scope.text?.(world),
      recordRef: r.scope.recordRef,
      date: r.scope.date,
    },
    reasonText: r.reasonText?.(world),
    reason: r.reason,
  };
}

function requestRecords(c: Ctx, r: Req): { records: AcademyRequestRecord[]; families: number } {
  const { world } = c;
  const record = recordOf(world, r);
  const date = r.scope.date ?? LOCAL_TODAY;
  if (record.kind === "session_register") {
    const present = record.athletes.filter((a) => a.present);
    const adults = record.staffOnDuty.map((a) => ({
      name: a.name,
      initials: initialsOf(a.name.en),
      picture: a.picture,
    }));
    const group = record.session.ageGroup;
    return {
      families: present.length,
      records: [
        {
          id: "rec_register",
          asked: true,
          title: {
            key: "record_register",
            params: { group, date, from: record.session.from, to: record.session.to },
          },
          preview: {
            title: {
              key: "preview_register",
              params: { group, date, from: record.session.from, to: record.session.to },
            },
            present: present.length,
            adults,
            rows: present.slice(0, 5).map((a) => ({
              athleteRef: a.athleteRef,
              attendance: "present" as const,
            })),
            more: Math.max(0, present.length - 5),
          },
        },
        {
          id: "rec_register_other",
          asked: false,
          title: { key: "record_register_other", params: { group, date: addDays(date, 1) } },
          notAsked: { key: "not_asked_other_date" },
        },
        {
          id: "rec_notes",
          asked: false,
          title: { key: "record_coach_notes", params: { date } },
          notAsked: { key: "not_asked_not_register" },
        },
        {
          id: "rec_incidents",
          asked: false,
          title: { key: "record_incidents", params: { date } },
          notAsked: { key: "not_asked_none_that_day" },
        },
      ],
    };
  }
  const only: AcademyRequestRecord = {
    id: "rec_asked",
    asked: true,
    title:
      record.kind === "incident_report"
        ? { key: "record_incident", params: { date: r.scope.date ?? date } }
        : record.kind === "staff_credential"
          ? { key: "record_credential" }
          : { key: "record_complaint", params: { number: record.number } },
  };
  return { records: [only], families: record.kind === "incident_report" ? 1 : 0 };
}

function requestDetail(c: Ctx, r: Req): AcademyRequest {
  const { world, rt } = c;
  const row = requestRow(c, r)!;
  const answers = rt.state.academySide.requestAnswers[r.serial] ?? [];
  const { records, families } = requestRecords(c, r);
  const basis = world.def.recordBases.find((b) => b.id === r.basis) ?? world.def.recordBases[0]!;
  const question = [...answers].reverse().find((a) => a.kind === "question");
  const person = ownerPerson(c);
  const owner = c.role === "owner";
  const open = row.state === "waiting" || row.state === "question";
  return {
    ...row,
    basis: basis.label,
    readDays: r.days,
    identityAsked: r.includeIdentity,
    families,
    records,
    askedRecordId: records[0]!.id,
    question: question ? { text: question.text ?? "", at: world.at(question.at) } : null,
    refusal: r.refusal
      ? {
          text: r.refusal.note ?? null,
          reasonKey: r.refusal.note ? null : r.refusal.reasonKey,
          at: world.at(r.refusal.at),
        }
      : null,
    shared: r.shared
      ? {
          at: world.at(r.shared.at),
          by: person,
          readableUntil: r.readableUntil ? r.readableUntil.slice(0, 10) : null,
          opened: r.openings.length > 0,
        }
      : null,
    reasonLength: { min: REQUEST_ANSWER_MIN, max: REQUEST_ANSWER_MAX },
    can: {
      share: owner && open,
      ask: owner && open,
      refuse: owner && open,
      withdraw: owner && row.state === "shared",
    },
  };
}

function findRequest(c: Ctx, id: string): Req {
  const r = requestsOfAcademy(c.rt.state, c.key).find((x) => idOf(c.world, x) === id);
  if (!r || !requestRow(c, r)) throw notFound();
  return r;
}

/* -------------------------------------------------------------------------------- links */

function linksOf(c: Ctx): AuthorityLink[] {
  const { world, key, rt } = c;
  const answered = (id: string) => rt.state.academySide.links[`${key}:${id}`];
  const academy = world.academy(key);
  const pilot = PILOT_SEEDS.find((s) => s.academy === key);
  const office =
    world.profile.organisation.offices.find((o) => o.id === academy.officeId)?.name ?? null;
  const authorityDone = answered("lnk_authority");
  const authorityState = authorityDone
    ? authorityDone.state
    : pilot?.link === "waiting"
      ? "waiting"
      : "linked";
  const links: AuthorityLink[] = [
    {
      id: "lnk_authority",
      kind: "authority",
      name: world.authority.name,
      state: authorityState,
      since:
        authorityState === "linked"
          ? authorityDone
            ? authorityDone.on
            : (pilot?.on ?? ELITE_SHARE.linkedOn)
          : undefined,
      invitedOn: authorityState === "waiting" ? (pilot?.on ?? FEDERATION_ASKED_ON) : undefined,
      reminderOn: authorityState === "waiting" ? (pilot?.next ?? undefined) : undefined,
      acceptedBy:
        authorityState === "linked"
          ? {
              person: ownerPerson(c),
              on: authorityDone ? authorityDone.on : (pilot?.on ?? ELITE_SHARE.linkedOn),
            }
          : undefined,
      basis: world.def.academySide.linkBasis,
      required: true,
      scope: { sports: "all", branches: academy.branches.map((b) => b.name) },
      crosses: ["A", "B", "C", "D"],
      wouldShare: { figures: ELITE_SHARE.figures },
      contact: { phone: world.def.contact.phone, office },
      can: {
        accept: authorityState === "waiting" && c.role === "owner",
        decline: false,
        stop: false,
      },
    },
  ];
  if (isElite(c)) {
    const done = answered("lnk_federation");
    const state = done ? done.state : "waiting";
    const pool = academy.branches[1] ?? academy.branches[0]!;
    links.push({
      id: "lnk_federation",
      kind: "federation",
      name: world.def.access.outside.organisation,
      state,
      since: state === "linked" ? done?.on : undefined,
      invitedOn: state === "waiting" ? FEDERATION_ASKED_ON : undefined,
      askedBy: {
        name: world.def.access.outside.name,
        title: world.def.academySide.federationTitle,
      },
      acceptedBy: state === "linked" && done ? { person: ownerPerson(c), on: done.on } : undefined,
      basis: null,
      required: false,
      scope: { sports: ["swimming"], branches: [pool.name] },
      crosses: ["A", "C"],
      wouldShare: { figures: 3 },
      contact: { phone: null, office: null },
      can: {
        accept: state === "waiting" && c.role === "owner",
        decline: state === "waiting" && c.role === "owner",
        stop: state === "linked" && c.role === "owner",
      },
    });
  }
  return links;
}

function linksView(c: Ctx): AuthorityLinks {
  const links = linksOf(c);
  return {
    links,
    waiting: links.filter((l) => l.state === "waiting").length,
    confirm: { method: "passkey", person: viewerPerson(c), role: c.role },
  };
}

function answerLink(c: Ctx, id: string, state: "linked" | "declined" | "stopped") {
  requireOwner(c);
  const link = linksOf(c).find((l) => l.id === id);
  if (!link) throw notFound();
  if (state === "stopped") {
    if (link.required)
      throw new ApiError(
        "failed_precondition",
        "The licence requires this link.",
        [],
        "link_required",
      );
    if (link.state !== "linked")
      throw new ApiError("failed_precondition", "The link is not active.", [], "not_linked");
  } else if (link.state !== "waiting")
    throw new ApiError("failed_precondition", "The link was answered.", [], "already_answered");
  c.rt.state.academySide.links = {
    ...c.rt.state.academySide.links,
    [`${c.key}:${id}`]: { state, on: LOCAL_TODAY, by: c.role },
  };
}

/* ---------------------------------------------------------------------- what we share */

/** The kinds of record the authority's officials opened before the log's first lines. */
const OLDER_OPENINGS = [
  { key: "opening_document", what: "insurance", reason: "inspection_prep" },
  { key: "opening_sample", what: "credentials_sample", reason: "sample_check" },
  { key: "opening_document", what: "premises", reason: "evidence_review" },
] as const;
const OLDER_OFFICIALS: readonly OfficialKey[] = ["inspector_b", "inspector_c", "licensing"];

/** How many openings the log holds: the board's count and every one made in the demo, or the lines there are. */
function openingsTotal(
  c: Ctx,
  link: { kind: string },
  reqs: readonly Req[],
  listed: number,
): number {
  return isElite(c) && link.kind === "authority"
    ? ELITE_SHARE.openings +
        reqs.reduce((n, r) => n + (c.rt.state.requestOpenings[r.serial]?.length ?? 0), 0)
    : listed;
}

/** Every opening of the academy's records by the authority's officials, newest first: the log the page shows four lines of. */
function openingsLog(c: Ctx, link: AuthorityLink, reqs: readonly Req[]): ShareOpening[] {
  const { world, rt } = c;
  const openings: ShareOpening[] = [];
  if (link.kind === "authority" && link.state === "linked") {
    if (isElite(c))
      for (const o of ELITE_OPENINGS) {
        const official = world.official(o.official);
        openings.push({
          id: `opn_seed_${o.at}`,
          official: {
            ...world.officialRef(o.official),
            role: official.role,
            office: officeOfOfficial(world, o.official),
          },
          at: world.at(o.at),
          what:
            o.what === "request_view"
              ? { key: "opening_request_view", params: { request: "2026-0113" } }
              : {
                  key: `opening_${o.what === "insurance" ? "document" : o.what === "premises" ? "document" : "sample"}`,
                  params: { what: o.what },
                },
          reason: { key: `reason_${o.reason}` },
        });
      }
    for (const r of reqs)
      for (const o of r.openings) {
        const official = world.official(o.by as OfficialKey);
        if (openings.some((x) => x.at === world.at(o.at) && x.official.id === official.id))
          continue;
        openings.push({
          id: `opn_${r.serial}_${o.at}`,
          official: {
            ...world.officialRef(o.by as OfficialKey),
            role: official.role,
            office: officeOfOfficial(world, o.by as OfficialKey),
          },
          at: world.at(o.at),
          what: { key: "opening_request_view", params: { request: r.serial } },
          reason: { key: "reason_named_request" },
        });
      }
    // The board's count is every opening so far: the ones before the log's first lines are the same
    // few adults opening the same kinds of record on the days before (invented, level B: adults only).
    const total = openingsTotal(c, link, reqs, openings.length);
    for (let i = 0; openings.length < total; i += 1) {
      const kind = OLDER_OPENINGS[i % OLDER_OPENINGS.length]!;
      const who = OLDER_OFFICIALS[i % OLDER_OFFICIALS.length]!;
      const official = world.official(who);
      const at = new Date(
        Date.UTC(2026, 10, 9 - Math.floor(i / 2), i % 2 ? 15 : 10, 20 - (i % 3) * 5),
      )
        .toISOString()
        .slice(0, 19);
      openings.push({
        id: `opn_old_${i + 1}`,
        official: {
          ...world.officialRef(who),
          role: official.role,
          office: officeOfOfficial(world, who),
        },
        at: world.at(at),
        what: { key: kind.key, params: { what: kind.what } },
        reason: { key: `reason_${kind.reason}` },
      });
    }
    openings.sort((a, b) => b.at.localeCompare(a.at));
  }
  return openings;
}

function shareOf(c: Ctx, linkId?: string): WhatWeShare {
  const { world, key, rt } = c;
  const links = linksOf(c);
  const link =
    links.find((l) => l.id === linkId) ?? links.find((l) => l.state === "linked") ?? links[0]!;
  if (linkId && link.id !== linkId) throw notFound();
  const p = privacyFor(world.profile);
  const floor = world.profile.minCount;
  const standing = ACADEMY_STANDING[key];
  const staff = standing.staff;
  const person = (index: number) => staffPerson(c, index);

  let figures: ShareFigure[] = [];
  let figuresTotal = 0;
  let documents: ShareDocument[] = [];
  let documentsTotal = 0;
  if (link.state === "linked" && link.kind === "authority") {
    const athletes = world.academy(key).athletes ?? 0;
    const cut = p.count(athletes);
    figures = [
      {
        key: "staff_verified",
        value: {
          key: "staff_verified",
          params: { met: staff?.fullyVerified ?? 0, of: staff?.total ?? 0 },
        },
        sentAt: "02:00",
        children: false,
      },
      {
        key: "credentials_expiring",
        value: {
          key: "credentials_expiring",
          params: { count: isElite(c) ? ELITE_SHARE.expiring : 0 },
        },
        sentAt: "02:00",
        children: false,
      },
      {
        key: "training_coverage",
        value: {
          key: "training_coverage",
          params: { met: Math.max(0, (staff?.total ?? 0) - 1), of: staff?.total ?? 0 },
        },
        sentAt: "02:00",
        children: false,
      },
      {
        key: "sessions_within_ratio",
        value: {
          key: "sessions_within_ratio",
          params: { pct: ELITE_SHARE.ratio.pct, sessions: ELITE_SHARE.ratio.sessions },
        },
        sentAt: "02:00",
        children: false,
      },
      {
        key: "athletes_cells",
        value: {
          key: "athletes_cells",
          params: isElite(c)
            ? {
                total: ELITE_SHARE.athletes.total,
                cells: ELITE_SHARE.athletes.cells,
                hidden: ELITE_SHARE.athletes.hidden,
              }
            : {
                total: cut.kind === "value" ? athletes : 0,
                cells: 0,
                hidden: cut.kind === "value" ? 0 : 1,
              },
        },
        sentAt: "02:00",
        children: true,
      },
      {
        key: "incidents_by_kind",
        value: {
          key: "incidents_by_kind",
          params: {
            injury: isElite(c) ? ELITE_SHARE.incidents.injury : standing.incidents12Months,
          },
        },
        sentAt: "02:00",
        children: true,
      },
      {
        key: "concerns_banded",
        value: { key: "concerns_banded", params: { floor } },
        sentAt: "02:00",
        children: true,
      },
      {
        key: "sessions_now",
        value: {
          key: "sessions_now",
          params: {
            sessions: ELITE_SHARE.sessionsNow.sessions,
            athletes: ELITE_SHARE.sessionsNow.athletes,
          },
        },
        sentAt: "16:40",
        children: true,
      },
    ];
    figuresTotal = ELITE_SHARE.figures;
    const owner = ownerPerson(c);
    documents = [
      {
        id: "doc_premises",
        title: { key: "doc_premises" },
        on: ELITE_REQUIREMENTS.premisesSentOn,
        by: owner,
        state: "in_review",
      },
      {
        id: "doc_policy",
        title: { key: "doc_policy", params: { version: 4 } },
        on: "2026-10-02",
        by: owner,
        state: "approved",
      },
      {
        id: "doc_insurance",
        title: { key: "doc_insurance" },
        on: ELITE_REQUIREMENTS.sentOn.insurance,
        by: person(ELITE_STAFF.admin),
        state: "expiring",
        expiresInDays: daysBetween(LOCAL_TODAY, ELITE_REQUIREMENTS.insuranceEnds),
      },
    ];
    documentsTotal = ELITE_SHARE.documents;
  } else if (link.state === "linked") {
    figures = [
      {
        key: "swimmers_cells",
        value: { key: "athletes_cells", params: { total: 96, cells: 8, hidden: 1 } },
        sentAt: "02:00",
        children: true,
      },
      {
        key: "swim_coaches",
        value: { key: "staff_verified", params: { met: 2, of: 3 } },
        sentAt: "02:00",
        children: false,
      },
      {
        key: "lifeguard_sessions",
        value: { key: "sessions_within_ratio", params: { pct: 100, sessions: 118 } },
        sentAt: "02:00",
        children: false,
      },
    ];
    figuresTotal = 3;
  }

  // Requests and openings only for the authority's own link.
  const reqs =
    link.kind === "authority" && link.state === "linked" ? requestsOfAcademy(rt.state, key) : [];
  const requests: ShareRequestRow[] = [];
  for (const r of reqs) {
    const row = requestRow(c, r);
    if (
      !row ||
      !["shared", "ended", "withdrawn", "refused", "waiting", "question"].includes(row.state)
    )
      continue;
    const state: ShareRequestRow["state"] =
      row.state === "shared"
        ? "shared"
        : row.state === "waiting" || row.state === "question"
          ? "waiting"
          : row.state === "refused"
            ? "refused"
            : row.state === "withdrawn"
              ? "withdrawn"
              : "closed";
    requests.push({
      id: row.id,
      line: {
        key: r.kind === "session_register" ? "request_register" : "request_incident",
        params: { date: r.scope.date ?? "", group: "U12" },
      },
      state,
      sharedBy: r.shared ? ownerPerson(c) : undefined,
      sharedAt: r.shared ? world.at(r.shared.at) : undefined,
      readableUntil: r.readableUntil?.slice(0, 10),
      familyTold: r.shared?.familyTold ?? false,
      askedBy: row.askedBy,
      approvedBy: row.approvedBy,
      endedOn: r.endedAt?.slice(0, 10),
      can: { withdraw: c.role === "owner" && state === "shared" },
    });
  }

  const openings = openingsLog(c, link, reqs);

  return {
    link,
    figures: { total: figuresTotal, shown: figures },
    documents: { total: documentsTotal, shown: documents },
    requests,
    openings: {
      // The board's 27 are every opening so far; each one made in the demo is one more.
      total: openingsTotal(c, link, reqs, openings.length),
      sinceLinked: link.since ?? null,
      shown: openings.slice(0, 4),
    },
    software: [],
  };
}

/**
 * The whole log of openings for an export: every line, not the four the page shows. The link is the
 * one asked for (default the first linked); a link that is not the authority's, or not linked, has no
 * log (`failed_precondition`, reason `not_linked`).
 */
export function openingsForExport(rt: FixtureRuntime, linkId?: string): ShareOpening[] {
  const c = ctxOf(rt);
  const links = linksOf(c);
  const link =
    links.find((l) => l.id === linkId) ?? links.find((l) => l.state === "linked") ?? links[0]!;
  if (linkId && link.id !== linkId) throw notFound();
  if (link.kind !== "authority" || link.state !== "linked")
    throw new ApiError(
      "failed_precondition",
      "This link has no log of openings.",
      [],
      "not_linked",
    );
  return openingsLog(c, link, requestsOfAcademy(rt.state, c.key));
}

/* ------------------------------------------------------------------------------ badge */

function badgeOf(c: Ctx): BadgeView {
  const { world, key, rt } = c;
  const a = world.academy(key);
  const licenceOk = ["licensed", "conditions", "expiring"].includes(a.licence.status);
  const bandOk = a.band === "meets" || a.band === "improving";
  const showing = licenceOk && bandOk;
  const whyNot: BadgeView["whyNot"] = showing
    ? null
    : a.licence.status === "paused" || a.licence.status === "suspended"
      ? "paused"
      : !licenceOk
        ? "lapsed"
        : a.band === "provisional"
          ? "provisional"
          : "below";
  const settings = rt.state.academySide.badge[key] ?? { show: true, places: ["footer" as const] };
  const slug = a.name.en
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 2)
    .join("");
  return {
    revision: revisionOf(rt.state, `badge:${key}`),
    band: a.band,
    licence: a.licence.status,
    showing: showing && settings.show,
    whyNot,
    settings,
    linksTo: world.authority.hosts.register,
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    site: {
      host: `${slug}.sites.academorix.com`,
      savedBy: ownerPerson(c),
      savedAt: BADGE_SITE_SAVED,
    },
    cameOff:
      a.band === "below" && key === "karate"
        ? { on: BADGE_CAME_OFF_ON, was: "improving", now: "below", reason: "gate_failed" }
        : null,
    rows: [
      { case: "shown_meets", licence: "licensed", band: "meets", shown: true },
      { case: "shown_improving", licence: "licensed", band: "improving", shown: true },
      { case: "provisional", licence: "provisional", band: null, shown: false },
      { case: "below", licence: "licensed", band: "below", shown: false },
      { case: "paused", licence: "paused", band: null, shown: false },
      { case: "lapsed", licence: "lapsed", band: null, shown: false },
    ],
  };
}

/* ------------------------------------------------------------------------ the session */

function sessionOf(c: Ctx): AcademySideSession {
  const { world, key } = c;
  const a = world.academy(key);
  const reqs = requirementsOf(c);
  const visits = visitsOf(c).visits;
  const findings = actionsOf(c).filter((x) => x.status === "waiting" || x.status === "overdue");
  const requests = requestsOfAcademy(c.rt.state, key)
    .map((r) => requestRow(c, r))
    .filter((r) => r?.state === "waiting");
  const links = linksOf(c).filter((l) => l.state === "waiting");
  const needsYou: ActivityItem[] = [];
  const updates: ActivityItem[] = [];

  for (const v of visits)
    needsYou.push({
      id: `act_visit_${v.id}`,
      line: {
        key: "visit_planned",
        params: { date: v.date, time: v.from },
        names: { branch: v.branch.name },
      },
      on: v.told?.on ?? LOCAL_TODAY,
      target: { page: "visits", id: v.id },
    });
  for (const g of reqs.groups)
    for (const r of g.rows) {
      if (r.state === "needs_you")
        needsYou.push({
          id: `act_req_${r.id}`,
          line:
            r.id === "req_first_aid"
              ? { key: "first_aid_expired", names: r.detail?.names }
              : {
                  key: "requirement_needs",
                  params: { standard: String(r.title.params?.standard ?? "") },
                },
          on: LOCAL_TODAY,
          target: { page: "requirements", id: r.id },
        });
      else if (r.id === "req_insurance" && r.state === "approved")
        needsYou.push({
          id: `act_req_${r.id}`,
          line: { key: "insurance_ending", params: { date: ELITE_REQUIREMENTS.insuranceEnds } },
          on: LOCAL_TODAY,
          target: { page: "requirements", id: r.id },
        });
    }
  for (const f of findings)
    needsYou.push({
      id: `act_finding_${f.id}`,
      line: { key: "finding_to_answer", params: { by: f.replyBy } },
      on: f.raisedOn,
      target: { page: "findings", id: f.id },
    });
  for (const r of requests)
    if (r)
      needsYou.push({
        id: `act_request_${r.id}`,
        line: { key: "request_waiting", params: { request: r.id } },
        on: r.receivedAt.slice(0, 10),
        target: { page: "requests", id: r.id },
      });
  for (const l of links)
    needsYou.push({
      id: `act_link_${l.id}`,
      line: { key: "link_asked" },
      on: l.invitedOn ?? LOCAL_TODAY,
      target: { page: "links", id: l.id },
    });

  if (isElite(c)) {
    updates.push({
      id: "act_pack",
      line: {
        key: "pack_published",
        params: {
          version: ELITE_REQUIREMENTS.packV4.version,
          date: ELITE_REQUIREMENTS.packV4.from,
        },
      },
      on: ELITE_REQUIREMENTS.packV4.publishedOn,
      target: { page: "requirements", id: "req_training_v4" },
    });
  }
  for (const r of requestsOfAcademy(c.rt.state, key))
    if (r.openings.length)
      updates.push({
        id: `act_opened_${r.serial}`,
        line: { key: "request_opened", params: { request: r.serial } },
        on: r.openings[r.openings.length - 1]!.at.slice(0, 10),
        time: r.openings[r.openings.length - 1]!.at.slice(11, 16),
        target: { page: "share" },
      });

  const counts: Record<AcademySidePage, number> = {
    requirements: reqs.counts.needsYou,
    share: 0,
    visits: visits.filter((v) => v.can.confirm).length,
    findings: findings.length,
    requests: requests.length,
    badge: 0,
    links: links.length,
  };
  return {
    academy: {
      id: a.id,
      name: a.name,
      branches: a.branches.map((b) => ({ id: b.id, name: b.name })),
      sports: a.sports,
    },
    viewer: { ...viewerPerson(c), role: c.role, canManageMoney: c.role === "owner" },
    authority: {
      shortName: world.authority.shortName,
      name: world.authority.name,
      phone: world.def.contact.phone,
    },
    counts,
    activity: { needsYou, updates },
  };
}

/* ------------------------------------------------------------------------ the adapter */

export function academySideFixture(rt: FixtureRuntime): AcademySideApi {
  const c = () => ctxOf(rt);
  return {
    getAcademySide: () => rt.read("getAcademySide", () => sessionOf(c())),

    getAcademyRequirements: () => rt.read("getAcademyRequirements", () => requirementsOf(c())),
    getAcademyRequirement: ({ requirementId }) =>
      rt.read("getAcademyRequirement", () => detailOf(c(), requirementId)),
    sendAcademyRequirement: (input) =>
      rt.write("sendAcademyRequirement", input.idempotencyKey, () => {
        const ctx = c();
        const detail = detailOf(ctx, input.requirementId);
        if (detail.mode !== "send")
          throw new ApiError(
            "failed_precondition",
            "Nothing is asked of you here.",
            [],
            "not_asked",
          );
        let fileName = "";
        let fileId: string | undefined;
        if (input.source === "reuse") {
          if (ctx.role !== "owner")
            throw new ApiError(
              "permission_denied",
              "Payment requirements are for owners and finance.",
              [],
              "no_money_permission",
            );
          if (!detail.reuse)
            throw new ApiError(
              "failed_precondition",
              "There is no copy to reuse.",
              [],
              "nothing_to_reuse",
            );
          fileName = detail.reuse.fileName;
        } else if (input.fileId !== undefined) {
          const f = claimFile(
            rt,
            input.fileId,
            { kind: "academy", key: ctx.key },
            ["evidence_document"],
            "fileId",
          );
          fileName = f.name;
          fileId = f.id;
        } else {
          fileName = String(input.fileName ?? "").trim();
          if (!/\.(pdf|jpe?g|png)$/i.test(fileName))
            throw field("fileName", "Send a PDF, JPG or PNG.", "file_type");
        }
        rt.state.academySide.sent = {
          ...rt.state.academySide.sent,
          [input.requirementId]: {
            at: ctx.world.at(LOCAL_NOW).slice(0, 25),
            fileName,
            reused: input.source === "reuse",
            ...(fileId ? { fileId } : {}),
          },
        };
        attachFiles(rt, `evidence:${input.requirementId}`, fileId ? [fileId] : []);
        return detailOf(ctx, input.requirementId);
      }),

    getAuthorityLinks: () => rt.read("getAuthorityLinks", () => linksView(c())),
    acceptAuthorityLink: ({ linkId, idempotencyKey }) =>
      rt.write("acceptAuthorityLink", idempotencyKey, () => {
        const ctx = c();
        answerLink(ctx, linkId, "linked");
        return linksView(ctx);
      }),
    declineAuthorityLink: ({ linkId, idempotencyKey }) =>
      rt.write("declineAuthorityLink", idempotencyKey, () => {
        const ctx = c();
        if (linksOf(ctx).find((l) => l.id === linkId)?.required)
          throw new ApiError(
            "failed_precondition",
            "The licence requires this link.",
            [],
            "link_required",
          );
        answerLink(ctx, linkId, "declined");
        return linksView(ctx);
      }),

    getWhatWeShare: (input) => rt.read("getWhatWeShare", () => shareOf(c(), input?.linkId)),
    stopSharing: ({ linkId, idempotencyKey }) =>
      rt.write("stopSharing", idempotencyKey, () => {
        const ctx = c();
        answerLink(ctx, linkId, "stopped");
        return linksView(ctx);
      }),

    getAcademyVisits: () => rt.read("getAcademyVisits", () => visitsOf(c())),
    confirmVisit: ({ visitId, idempotencyKey }) =>
      rt.write("confirmVisit", idempotencyKey, () => {
        const ctx = c();
        const v = visitOf(ctx, visitId);
        if (!v.can.confirm)
          throw new ApiError(
            "failed_precondition",
            "The visit cannot be confirmed.",
            [],
            "not_confirmable",
          );
        rt.state.academySide.visitsConfirmed = {
          ...rt.state.academySide.visitsConfirmed,
          [visitId]: LOCAL_TODAY,
        };
        bumpRevision(rt.state, `visit:${visitId}`);
        return visitsOf(ctx);
      }),
    askToMoveVisit: ({ visitId, date, idempotencyKey }) =>
      rt.write("askToMoveVisit", idempotencyKey, () => {
        const ctx = c();
        const v = visitOf(ctx, visitId);
        if (!v.can.askToMove)
          throw new ApiError(
            "failed_precondition",
            "A move was already asked for.",
            [],
            "already_asked",
          );
        if (date !== null && !(v.closure?.freeDays ?? []).includes(date))
          throw field("date", "Choose one of the days both are free.");
        rt.state.academySide.visitsMoved = {
          ...rt.state.academySide.visitsMoved,
          [visitId]: { on: LOCAL_TODAY, date },
        };
        bumpRevision(rt.state, `visit:${visitId}`);
        return visitsOf(ctx);
      }),
    addVisitTask: ({ visitId, text, assigneeIndex, idempotencyKey }) =>
      rt.write("addVisitTask", idempotencyKey, () => {
        const ctx = c();
        visitOf(ctx, visitId);
        const words = String(text ?? "").trim();
        refuseAPerson("text", words);
        if (words.length < 3 || words.length > 200)
          throw field("text", "Write the task in a few words.");
        const team = visitsOf(ctx).team;
        if (!Number.isInteger(assigneeIndex) || assigneeIndex < 0 || assigneeIndex >= team.length)
          throw field("assigneeIndex", "Choose who does it.");
        const existing = rt.state.academySide.visitTasks[visitId] ?? [];
        rt.state.academySide.visitTasks = {
          ...rt.state.academySide.visitTasks,
          [visitId]: [
            ...existing,
            { id: `d${existing.length + 1}`, text: words, assignee: assigneeIndex },
          ],
        };
        bumpRevision(rt.state, `visit:${visitId}`);
        return visitsOf(ctx);
      }),
    setVisitTask: ({ visitId, taskId, done, revision, idempotencyKey }) =>
      rt.write("setVisitTask", idempotencyKey, () => {
        const ctx = c();
        const v = visitOf(ctx, visitId);
        checkRevision(rt.state, `visit:${visitId}`, revision);
        if (!v.tasks.some((t) => t.id === taskId)) throw notFound();
        rt.state.academySide.taskDone = {
          ...rt.state.academySide.taskDone,
          [`${visitId}:${taskId}`]: done === true,
        };
        bumpRevision(rt.state, `visit:${visitId}`);
        return visitsOf(ctx);
      }),

    getAcademyFindings: () =>
      rt.read("getAcademyFindings", (): AcademyFindings => {
        const ctx = c();
        const { world, key } = ctx;
        const rank = { overdue: 0, needs_reply: 1, reply_sent: 2, closed: 3 } as const;
        const findings = actionsOf(ctx)
          .map((a) => findingRow(ctx, a))
          .sort((x, y) => rank[x.state] - rank[y.state] || x.replyBy.localeCompare(y.replyBy));
        const last = lastInspectionOf(key);
        const academy = world.academy(key);
        const checklist = last ? checklistOf(last) : null;
        const notMet = last
          ? (last.findings?.critical ?? 0) +
            (last.findings?.major ?? 0) +
            (last.findings?.minor ?? 0)
          : 0;
        return {
          findings,
          lastReport:
            last && checklist
              ? {
                  inspectionId: last.id,
                  number: inspectionNumber(world, last),
                  kind: last.kind,
                  branch: (academy.branches[last.branch] ?? academy.branches[0]!).name,
                  date: last.date,
                  inspector: {
                    ...world.officialRef(last.inspector),
                    office: officeOfOfficial(world, last.inspector),
                  },
                  receivedOn: last.date,
                  items: checklist.items ?? CHECKLIST.items,
                  met: (checklist.items ?? CHECKLIST.items) - notMet,
                  notMet,
                  notSeen: 0,
                  newFindings: notMet,
                  signature: null,
                }
              : null,
        };
      }),
    getAcademyFinding: ({ findingId }) =>
      rt.read("getAcademyFinding", () => {
        const ctx = c();
        return findingDetail(ctx, findingOf(ctx, findingId));
      }),
    checkFindingPhoto: ({ findingId, fileName, fileId, idempotencyKey }) =>
      rt.write("checkFindingPhoto", idempotencyKey, () => {
        const ctx = c();
        findingOf(ctx, findingId);
        if (fileId !== undefined) {
          // The server's check of an uploaded photo: the scan has already decided.
          const f = filesOf(rt).files[fileId];
          if (!f || f.deleted || f.uploader.kind !== "academy" || f.uploader.key !== ctx.key)
            throw notFound();
          if (f.purpose !== "visit_photo")
            throw field("fileId", "This file was sent for something else.", "wrong_purpose");
          const ref = fileRef(rt, f);
          if (ref.scanState === "pending")
            throw new ApiError(
              "failed_precondition",
              "The photo is still being checked.",
              [],
              "scan_pending",
            );
          if (ref.scanState === "rejected" && ref.reason !== "photo_refused")
            throw field("fileId", "This file was refused.", ref.reason);
          return ref.scanState === "rejected"
            ? { fileId, accepted: false, reason: "person_in_photo" as const }
            : { fileId, accepted: true };
        }
        return PERSON_IN_PHOTO.test(String(fileName ?? ""))
          ? { accepted: false, reason: "person_in_photo" as const }
          : { accepted: true };
      }),
    replyToFinding: (input) =>
      rt.write("replyToFinding", input.idempotencyKey, () => {
        const ctx = c();
        requireOwner(ctx);
        const a = findingOf(ctx, input.findingId);
        if (a.status !== "waiting" && a.status !== "overdue")
          throw new ApiError("failed_precondition", "A reply was sent.", [], "already_replied");
        const text = String(input.text ?? "").trim();
        refuseAPerson("text", text);
        const problems: ApiFieldError[] = [];
        if (!text || text.length > FINDING_REPLY_MAX)
          problems.push({ field: "text", message: "Say what you did, in up to 1000 characters." });
        const given = Array.isArray(input.files) ? input.files : [];
        if (given.length > 6) problems.push({ field: "files", message: "At most 6 files." });
        // An uploaded file is the academy's own, of the purpose its kind says, and clean: its name is the file's.
        const files = given.map((f) => {
          if (f.fileId === undefined) return f;
          const claimed = claimFile(
            rt,
            f.fileId,
            { kind: "academy", key: ctx.key },
            [f.kind === "photo" ? "visit_photo" : "evidence_document"],
            "files",
          );
          return { name: claimed.name, kind: f.kind, fileId: claimed.id };
        });
        const person = files.find((f) => f.kind === "photo" && PERSON_IN_PHOTO.test(f.name));
        if (person)
          throw new ApiError(
            "invalid_argument",
            "A photo with a person in it is not added.",
            [{ field: "files", message: "A photo with a person in it is not added." }],
            "person_in_photo",
          );
        if (problems.length) throw new ApiError("invalid_argument", "Check the reply.", problems);
        const event: StoredCorrectiveEvent = {
          kind: "academy_reply",
          on: LOCAL_TODAY,
          time: NOW_TIME,
          message: text,
          files: files.map((f) => ({
            name: f.name,
            kind: f.kind,
            ...(f.fileId ? { fileId: f.fileId } : {}),
          })),
        };
        attachFiles(
          rt,
          `finding:${a.id}`,
          files.flatMap((f) => (f.fileId ? [f.fileId] : [])),
        );
        rt.state.correctiveEvents = {
          ...rt.state.correctiveEvents,
          [a.id]: [...(rt.state.correctiveEvents[a.id] ?? []), event],
        };
        return findingDetail(ctx, findingOf(ctx, input.findingId));
      }),

    getAcademyRequests: () =>
      rt.read("getAcademyRequests", (): AcademyRequests => {
        const ctx = c();
        const requests = requestsOfAcademy(rt.state, ctx.key)
          .map((r) => requestRow(ctx, r))
          .filter((r): r is AcademyRequestRow => r !== null);
        return { requests, waiting: requests.filter((r) => r.state === "waiting").length };
      }),
    getAcademyRequest: ({ requestId }) =>
      rt.read("getAcademyRequest", () => {
        const ctx = c();
        return requestDetail(ctx, findRequest(ctx, requestId));
      }),
    shareRequest: ({ requestId, recordIds, idempotencyKey }) =>
      rt.write("shareRequest", idempotencyKey, () => {
        const ctx = c();
        requireOwner(ctx);
        const r = findRequest(ctx, requestId);
        const detail = requestDetail(ctx, r);
        if (!detail.can.share)
          throw new ApiError(
            "failed_precondition",
            "Nothing is waiting for you.",
            [],
            "not_waiting",
          );
        const ids = [...new Set(recordIds)];
        if (!ids.length) throw field("recordIds", "Choose the records to share.");
        const askedIds = detail.records.filter((x) => x.asked).map((x) => x.id);
        if (ids.some((id) => !askedIds.includes(id)))
          throw field("recordIds", "Only what the request names can be shared.", "not_asked");
        rt.state.academySide.requestAnswers = {
          ...rt.state.academySide.requestAnswers,
          [r.serial]: [
            ...(rt.state.academySide.requestAnswers[r.serial] ?? []),
            { kind: "shared", by: ctx.key, at: LOCAL_NOW },
          ],
        };
        return requestDetail(ctx, findRequest(ctx, requestId));
      }),
    refuseRequest: ({ requestId, reason, idempotencyKey }) =>
      rt.write("refuseRequest", idempotencyKey, () => {
        const ctx = c();
        requireOwner(ctx);
        const r = findRequest(ctx, requestId);
        if (!requestDetail(ctx, r).can.refuse)
          throw new ApiError(
            "failed_precondition",
            "Nothing is waiting for you.",
            [],
            "not_waiting",
          );
        const text = String(reason ?? "").trim();
        refuseAPerson("reason", text);
        if (text.length < REQUEST_ANSWER_MIN || text.length > REQUEST_ANSWER_MAX)
          throw field("reason", "Say why, in 20 to 500 characters.");
        rt.state.academySide.requestAnswers = {
          ...rt.state.academySide.requestAnswers,
          [r.serial]: [
            ...(rt.state.academySide.requestAnswers[r.serial] ?? []),
            { kind: "refused", by: ctx.key, at: LOCAL_NOW, text },
          ],
        };
        return requestDetail(ctx, findRequest(ctx, requestId));
      }),
    askRequestQuestion: ({ requestId, question, idempotencyKey }) =>
      rt.write("askRequestQuestion", idempotencyKey, () => {
        const ctx = c();
        requireOwner(ctx);
        const r = findRequest(ctx, requestId);
        if (!requestDetail(ctx, r).can.ask)
          throw new ApiError(
            "failed_precondition",
            "Nothing is waiting for you.",
            [],
            "not_waiting",
          );
        const text = String(question ?? "").trim();
        refuseAPerson("question", text);
        if (text.length < 5 || text.length > REQUEST_ANSWER_MAX)
          throw field("question", "Write your question.");
        rt.state.academySide.requestAnswers = {
          ...rt.state.academySide.requestAnswers,
          [r.serial]: [
            ...(rt.state.academySide.requestAnswers[r.serial] ?? []),
            { kind: "question", by: ctx.key, at: LOCAL_NOW, text },
          ],
        };
        return requestDetail(ctx, findRequest(ctx, requestId));
      }),
    withdrawRequestShare: ({ requestId, idempotencyKey }) =>
      rt.write("withdrawRequestShare", idempotencyKey, () => {
        const ctx = c();
        requireOwner(ctx);
        const r = findRequest(ctx, requestId);
        if (!requestDetail(ctx, r).can.withdraw)
          throw new ApiError(
            "failed_precondition",
            "Nothing is shared to withdraw.",
            [],
            "not_shared",
          );
        rt.state.academySide.requestAnswers = {
          ...rt.state.academySide.requestAnswers,
          [r.serial]: [
            ...(rt.state.academySide.requestAnswers[r.serial] ?? []),
            { kind: "withdrawn", by: ctx.key, at: LOCAL_NOW },
          ],
        };
        return requestDetail(ctx, findRequest(ctx, requestId));
      }),

    getAcademyBadge: () => rt.read("getAcademyBadge", () => badgeOf(c())),
    saveAcademyBadge: ({ show, places, revision, idempotencyKey }) =>
      rt.write("saveAcademyBadge", idempotencyKey, () => {
        const ctx = c();
        checkRevision(rt.state, `badge:${ctx.key}`, revision);
        const valid = ["footer", "hero", "about"];
        const chosen = Array.isArray(places) ? places.filter((p) => valid.includes(p)) : [];
        if (show && chosen.length === 0) throw field("places", "Choose where the badge shows.");
        rt.state.academySide.badge = {
          ...rt.state.academySide.badge,
          [ctx.key]: { show: show === true, places: [...new Set(chosen)] },
        };
        bumpRevision(rt.state, `badge:${ctx.key}`);
        return badgeOf(ctx);
      }),
  };
}

/** The sample owners (and the first academy's admin) the academy's side can be signed in as. */
export function academyViewers(rt: FixtureRuntime): DemoAcademyViewer[] {
  const world = rt.world();
  const current = rt.state.academySide.viewer;
  const c = ctxOf(rt);
  const out: DemoAcademyViewer[] = [];
  for (const key of ACADEMY_SIDE_KEYS) {
    const a = world.academy(key);
    const owner = world.def.owners[key];
    out.push({
      academyId: a.id,
      academyName: a.name,
      role: "owner",
      name: owner.name,
      initials: owner.initials,
      picture: world.pictureOf(owner.name),
      current: current.academy === key && current.role === "owner",
    });
    if (key === "elite") {
      const admin = staffPerson({ ...c, key }, ELITE_STAFF.admin);
      out.push({
        academyId: a.id,
        academyName: a.name,
        role: "admin",
        name: admin.name,
        initials: admin.initials,
        picture: admin.picture,
        current: current.academy === key && current.role === "admin",
      });
    }
  }
  return out;
}

export function signInAsAcademy(
  rt: FixtureRuntime,
  academyId: string,
  role: "owner" | "admin",
): void {
  const world = rt.world();
  const key = ACADEMY_SIDE_KEYS.find((k) => world.academy(k).id === academyId);
  if (!key) throw notFound();
  if (role !== "owner" && !(role === "admin" && key === "elite"))
    throw new ApiError("invalid_argument", "Choose who to sign in as.");
  rt.state.academySide.viewer = { academy: key, role };
}
