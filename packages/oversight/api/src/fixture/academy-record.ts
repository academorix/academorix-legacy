import type {
  AcademyDocument,
  AcademyDocuments,
  AcademyFacilities,
  AcademyRecordApi,
  AcademyShared,
  DocumentKind,
  FacilityBranch,
  FacilityKey,
  PillarKey,
  RecordPerson,
  SharedFigure,
  SharedLink,
  SharedOpening,
} from "../contracts/academy-record";
import type { LocalizedText } from "../contracts/common";
import { ApiError } from "../core/errors";
import { pdfBytes } from "../core/pdf";
import { staffOf, LINKED_ON } from "./academies-data";
import { branchesOf, staffMembers, staffSummary } from "./academies";
import { recordAudit } from "./admin-state";
import { storeSystemFile } from "./files";
import { ACADEMY_STANDING, LOCAL_NOW, LOCAL_TODAY, type AcademyKey } from "./base";
import { privacyFor } from "./privacy";
import { academyInReach, addDays } from "./reach";
import { requestRowsOf } from "./requests";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import { STARTED_ON, WAITING } from "./setup";
import type { World, WorldAcademy } from "./world";

/*
 * ACADEMY RECORD domain on sample data (boards CcAcademyLicence and CcAcademyShared): documents,
 * facilities and what the academy shares. Every call finds the academy through `academyInReach`
 * first, so an academy outside reach is `not_found` like one that does not exist. A document is
 * never part of an answer: `openAcademyDocument` records an opening and answers a link that works
 * for five minutes (the fixture holds no file).
 */

const LINK_SECONDS = 300;

const PILLAR_OF: Record<DocumentKind, PillarKey> = {
  trade_licence: "licensing",
  insurance_certificate: "licensing",
  premises_approval: "facilities",
  safeguarding_policy: "safeguarding",
  fees_policy: "financial",
  emergency_plan: "health_safety",
};

/** When an academy's insurance ends where it is not the sample default. */
const INSURANCE_TO: Partial<Record<AcademyKey, string>> = {
  elite: "2026-12-04",
  trail: "2026-12-20",
  ace_tennis: "2027-01-31",
};

/** Sessions run, and the share within the adult to child ratio, over the last 30 days. */
export const RATIO: Partial<Record<AcademyKey, { within: number; sessions: number }>> = {
  elite: { within: 636, sessions: 642 },
  gymnastics: { within: 404, sessions: 410 },
  falcons: { within: 104, sessions: 117 },
};

export function ratioOf(a: WorldAcademy): { within: number; sessions: number } | null {
  if (a.athletes === null || a.reportsThrough !== "academorix") return null;
  const known = RATIO[a.key];
  if (known) return known;
  const sessions = Math.max(12, Math.round(a.athletes * 1.4));
  return { within: Math.floor(sessions * 0.985), sessions };
}

/** Sessions on now at an academy that reports as it goes, and how many athletes are in them. */
const LIVE: Partial<Record<AcademyKey, { sessions: number; athletes: number }>> = {
  elite: { sessions: 4, athletes: 31 },
};

const today = (world: World) => world.now.slice(0, 10);

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function person(world: World, name: LocalizedText | undefined): RecordPerson | undefined {
  return name ? { name, picture: world.pictureOf(name) } : undefined;
}

function documentsOf(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyDocument[] {
  const { world } = caller;
  const staff = world.def.staff[a.key] ?? [];
  const owner = world.def.owners[a.key].name;
  const clerk = person(world, staff[1] ?? staff[0] ?? owner);
  const lead = person(world, owner);
  const safety = person(world, staff[3] ?? staff[1] ?? owner);
  const now = today(world);
  const out: AcademyDocument[] = [];
  const add = (
    doc: Omit<AcademyDocument, "pillar" | "canOpen" | "expiresInDays" | "branchId"> & {
      branchId?: string | null;
    },
  ) => {
    const left = doc.validTo ? daysBetween(now, doc.validTo) : undefined;
    out.push({
      ...doc,
      branchId: doc.branchId ?? null,
      pillar: PILLAR_OF[doc.kind],
      expiresInDays: left !== undefined && left >= 0 && left < 30 ? left : undefined,
      canOpen: doc.status !== "missing",
    });
  };
  const id = (suffix: string) => `doc_${a.key}_${suffix}`;

  if (a.licence.status === "applicant") {
    // An applicant has sent its first documents and nothing is approved yet.
    const sent = a.licence.date ?? "2026-11-03";
    add({
      id: id("trade"),
      kind: "trade_licence",
      status: "in_review",
      sentOn: sent,
      sentBy: clerk,
    });
    add({
      id: id("insurance"),
      kind: "insurance_certificate",
      status: "in_review",
      sentOn: sent,
      sentBy: clerk,
      note: { key: "public_liability" },
    });
    return out;
  }

  add({
    id: id("trade"),
    kind: "trade_licence",
    status: "approved",
    validTo: "2027-03-14",
    sentOn: "2026-09-02",
    sentBy: clerk,
    note: {
      key: "registry_checked",
      params: { date: state.registryChecks?.[a.key]?.on ?? "2026-11-13" },
    },
  });
  add({
    id: id("insurance"),
    kind: "insurance_certificate",
    status: "approved",
    validTo: INSURANCE_TO[a.key] ?? "2027-06-30",
    sentOn: "2026-09-02",
    sentBy: clerk,
    note: { key: "public_liability" },
  });
  const branches = branchesOf(caller, a, state);
  branches.forEach((b, i) => {
    const p = b.premises;
    add({
      id: id(`premises_${i + 1}`),
      kind: "premises_approval",
      branchId: b.id,
      status:
        p.status === "approved" ? "approved" : p.status === "in_review" ? "in_review" : "missing",
      validTo: p.validTo,
      sentOn: p.status === "approved" ? "2026-09-02" : p.sentOn,
      sentBy: p.status === "missing" ? undefined : p.status === "in_review" ? lead : clerk,
      issuedBy: world.def.premisesAuthority,
      note: p.status === "missing" ? { key: "no_approval_yet" } : undefined,
    });
  });
  add({
    id: id("safeguarding_v4"),
    kind: "safeguarding_policy",
    version: 4,
    status: "approved",
    reviewBy: "2027-10-02",
    sentOn: "2026-10-02",
    sentBy: lead,
    note: { key: "replaces_version", params: { version: 3 } },
  });
  add({
    id: id("safeguarding_v3"),
    kind: "safeguarding_policy",
    version: 3,
    status: "replaced",
    endedOn: "2026-10-02",
    sentOn: "2025-09-14",
    sentBy: lead,
    note: { key: "replaced_on", params: { date: "2026-10-02" } },
  });
  add({
    id: id("fees"),
    kind: "fees_policy",
    status: "approved",
    reviewBy: "2027-09-02",
    sentOn: "2026-09-02",
    sentBy: clerk,
    note: { key: "published_on_website" },
  });
  add({
    id: id("emergency"),
    kind: "emergency_plan",
    status: "approved",
    reviewBy: "2027-09-12",
    sentOn: "2026-09-14",
    sentBy: safety,
    note: { key: "last_drill", params: { date: "2026-09-12" } },
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------------------------------

function facilitiesOf(b: {
  sports: readonly string[];
  athletes: number;
}): FacilityBranch["facilities"] {
  const out: { key: FacilityKey; count: number; sport?: string }[] = [];
  for (const sport of b.sports) {
    if (sport === "football") out.push({ key: "pitches", count: b.athletes >= 100 ? 2 : 1, sport });
    else if (sport === "tennis") out.push({ key: "courts", count: 4, sport });
    else if (sport === "padel") out.push({ key: "courts", count: 3, sport });
    else if (sport === "basketball" || sport === "volleyball" || sport === "handball")
      out.push({ key: "courts", count: 2, sport });
    else if (sport === "karate") out.push({ key: "dojo", count: 1 });
    else if (sport === "gymnastics") out.push({ key: "hall", count: 1 });
    else if (sport === "swimming") {
      out.push({ key: "pool", count: 1 });
      if (b.athletes >= 50) out.push({ key: "learner_pool", count: 1 });
    } else if (sport === "athletics") out.push({ key: "track", count: 1 });
  }
  out.push({ key: "changing_rooms", count: 1 });
  return out;
}

function facilitiesView(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyFacilities {
  const { world, official } = caller;
  const staff = world.def.staff[a.key] ?? [];
  const lead = person(world, world.def.owners[a.key].name)!;
  const owner = staff[0] ? (person(world, staff[0]) ?? lead) : lead;
  const branches = branchesOf(caller, a, state).map((b): FacilityBranch => {
    const here = { sports: b.sports, athletes: b.athletes?.kind === "value" ? b.athletes.n : 0 };
    const pool = b.sports.includes("swimming");
    const gym = b.sports.includes("gymnastics");
    return {
      ...b,
      facilities: facilitiesOf(here),
      ...(pool || gym
        ? {
            checks: {
              kind: pool ? ("pool" as const) : ("apparatus" as const),
              status: a.key === "swim_new" ? ("not_seen" as const) : ("met" as const),
              note:
                a.key === "swim_new"
                  ? { key: "not_seen_yet" }
                  : pool
                    ? { key: "pool_logged_daily", params: { date: "2026-02-12" } }
                    : { key: "checked_on_visit", params: { date: LOCAL_TODAY, time: "09:30" } },
            },
          }
        : {}),
      ...(b.premises.status === "in_review" && b.premises.sentOn
        ? {
            approval: {
              sentOn: b.premises.sentOn,
              by: owner,
              reviewer: world.officialRef("licensing"),
            },
          }
        : {}),
    };
  });
  const count = (s: string) => branches.filter((b) => b.premises.status === s).length;
  void official;
  return {
    academy: { id: a.id, name: a.name },
    branches,
    summary: {
      approved: count("approved"),
      inReview: count("in_review"),
      missing: count("missing"),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------------------------

/** Openings of an academy's records by officials, before the demo began (board CcAcademyShared). */
function openingSeeds(world: World, a: WorldAcademy, state: FixtureState): SharedOpening[] {
  const at = (local: string) => world.at(local);
  const role = (key: Parameters<World["official"]>[0]) => world.official(key).role;
  const rows: SharedOpening[] = [];
  const req = requestRowsOf({ world, official: world.official("licensing") }, state, a.key).find(
    (r) => r.status === "shared",
  );
  if (req)
    rows.push({
      id: `open_${a.key}_req`,
      by: world.officialRef("licensing"),
      role: role("licensing"),
      at: at(LOCAL_NOW),
      what: { key: "request_view" },
      reason: { key: "named_request" },
      requestId: req.id,
    });
  rows.push(
    {
      id: `open_${a.key}_2`,
      by: world.officialRef("inspector_b"),
      role: role("inspector_b"),
      at: at("2026-11-11T09:12:00"),
      what: { key: "insurance_certificate" },
      reason: { key: "preparing_visit", params: { date: "2026-11-18" } },
    },
    {
      id: `open_${a.key}_3`,
      by: world.officialRef("inspector_b"),
      role: role("inspector_b"),
      at: at("2026-11-11T09:05:00"),
      what: { key: "staff_credentials", params: { count: 3 } },
      reason: { key: "sample_check" },
    },
    {
      id: `open_${a.key}_4`,
      by: world.officialRef("licensing"),
      role: role("licensing"),
      at: at("2026-11-10T14:30:00"),
      what: { key: "premises_approval" },
      branch: a.branches[a.branches.length - 1]?.name,
      reason: { key: "evidence_review" },
    },
  );
  return rows;
}

function sharedView(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyShared {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const staffRows = staffOf(a.key);
  void staffRows;
  const owner = world.def.owners[a.key];
  const first = state.shows.firstRun && WAITING.includes(a.key);
  const waiting = a.licence.status === "applicant" || first;
  const reminded = state.linkReminders[a.key]?.on ?? (first ? state.setupReminder?.on : undefined);
  const linkedOn = LINKED_ON[a.key] ?? "2026-09-02";
  const basis =
    world.def.recordBases.find((b) => b.id === "licence_condition")?.label ??
    world.def.recordBases[0]!.label;
  const link: SharedLink = waiting
    ? {
        state: "waiting",
        invitedOn: a.licence.status === "applicant" ? (a.licence.date ?? "2026-11-03") : STARTED_ON,
        ...(reminded ? { remindedOn: reminded } : {}),
      }
    : {
        state: "linked",
        acceptedBy: { name: owner.name, picture: world.pictureOf(owner.name) },
        acceptedOn: linkedOn,
        legalBasis: basis,
        since: linkedOn,
        figuresAt: "02:00",
        liveEveryMinutes: 5,
      };

  const standing = ACADEMY_STANDING[a.key];
  const members = staffMembers(world, a);
  const summary = staffSummary(a, members);
  const rows: SharedFigure[] = [];
  const night = world.workedOutAt;
  if (!waiting && standing.staff) {
    const total = standing.staff.total;
    rows.push(
      {
        key: "staff_verified",
        value: { kind: "of", n: standing.staff.fullyVerified, of: total, unit: "staff" },
        sentAt: night,
        every: "night",
      },
      {
        key: "credentials_expiring",
        value: { kind: "number", n: summary.expiring },
        sentAt: night,
        every: "night",
      },
      {
        key: "training_coverage",
        value: {
          kind: "of",
          n: total - (standing.staff.fullyVerified < total ? 1 : 0),
          of: total,
          unit: "staff",
        },
        sentAt: night,
        every: "night",
      },
    );
    const ratio = ratioOf(a);
    if (ratio)
      rows.push({
        key: "sessions_within_ratio",
        value: {
          kind: "rate",
          rate: p.rate(ratio.within, ratio.sessions, 1),
          sessions: ratio.sessions,
        },
        sentAt: night,
        every: "night",
      });
    if (a.athletes !== null) {
      // Sport by age band by gender: 8 cells for each sport, with the small ones suppressed.
      const cells: number[][] = [];
      const per = a.athletes / Math.max(1, a.sports.length);
      for (let s = 0; s < a.sports.length; s += 1) {
        const w = [0.14, 0.34, 0.37, 0.15];
        const girls = [0.41, 0.4, 0.38, 0.36];
        cells.push(
          ...w.map((share, i) => [
            Math.round(per * share * (s % 2 === 0 ? 1 : 0.85) * girls[i]!),
            Math.round(per * share * (s % 2 === 0 ? 1 : 0.85) * (1 - girls[i]!)),
          ]),
        );
      }
      const table = p.table(cells);
      const flat = table.flat();
      rows.push({
        key: "athletes_by_cell",
        value: {
          kind: "athletes",
          total: p.count(a.athletes),
          cells: flat.length,
          hidden: flat.filter((c) => c.kind === "suppressed").length,
        },
        sentAt: night,
        every: "night",
      });
    }
    const n = standing.incidents12Months;
    const injury = Math.round(n * 0.67);
    const illness = Math.round(n * 0.2);
    rows.push({
      key: "incidents_by_kind",
      value: {
        kind: "incidents",
        injury: p.banded(injury, false),
        illness: p.banded(illness, false),
        other: p.banded(Math.max(0, n - injury - illness), false),
      },
      sentAt: night,
      every: "night",
    });
    rows.push({
      key: "concerns_raised",
      value: {
        kind: "safety",
        value: p.banded(a.key === "falcons" ? 1 : 0, official.can.viewSafeguardingByAcademy),
      },
      sentAt: night,
      every: "night",
    });
    if (a.reportsThrough === "academorix" && a.athletes !== null) {
      const live = LIVE[a.key] ?? {
        sessions: 1 + (a.athletes % 3),
        athletes: (1 + (a.athletes % 3)) * 8,
      };
      rows.push({
        key: "sessions_now",
        value: { kind: "live", sessions: live.sessions, athletes: p.count(live.athletes) },
        sentAt: world.now,
        every: "five_minutes",
      });
    }
  }

  const demo = state.documentOpenings.filter((o) => o.academy === a.key);
  const seeds = waiting ? [] : openingSeeds(world, a, state);
  const demoRows: SharedOpening[] = demo.map((o, i) => {
    const doc = documentsOf(caller, a, state).find((d) => d.id === o.document);
    const by = world.officials.find((x) => x.key === o.by)!;
    return {
      id: `open_demo_${i}`,
      by: world.officialRef(by.key),
      role: by.role,
      at: world.at(o.at),
      what: { key: doc?.kind ?? "insurance_certificate" },
      reason: { key: by.role === "inspector" ? "preparing_visit_open" : "licence_review" },
    };
  });
  const latest = [...demoRows.reverse(), ...seeds].slice(0, 4);
  const total = waiting ? demo.length : (a.key === "elite" ? 27 : 6) + demo.length;

  const documents = documentsOf(caller, a, state);
  const sent = documents
    .filter((d) => d.sentOn && d.status !== "missing")
    .sort((x, y) => (y.sentOn ?? "").localeCompare(x.sentOn ?? ""));
  const requests = official.can.sections.includes("requests")
    ? requestRowsOf(caller, state, a.key)
    : null;
  return {
    academy: { id: a.id, name: a.name },
    link,
    requests: requests ? { total: requests.length, items: requests } : null,
    automatic: { total: 31, rows, workedOutAt: night },
    openings: { total, since: linkedOn, latest },
    documents: {
      total: documents.filter((d) => d.status !== "missing").length,
      latest: sent.slice(0, 3).map((d) => ({
        id: d.id,
        kind: d.kind,
        version: d.version,
        sentOn: d.sentOn,
        sentBy: d.sentBy,
        status: d.status,
      })),
    },
    can: { remind: official.can.planLicences && waiting && reminded !== LOCAL_TODAY },
  };
}

// ---------------------------------------------------------------------------------------------

export function academyRecordFixture(rt: FixtureRuntime): AcademyRecordApi {
  const academy = (caller: Caller, id: string) => academyInReach(caller, id);
  return {
    getAcademyDocuments: ({ academyId, pillar, show = "all" }) =>
      rt.read("getAcademyDocuments", () => {
        const caller = rt.caller("academies");
        const a = academy(caller, academyId);
        const all = documentsOf(caller, a, rt.state);
        const items = all
          .filter((d) => !pillar || d.pillar === pillar)
          .filter((d) => show === "all" || d.status !== "replaced");
        return {
          academy: { id: a.id, name: a.name },
          items,
          counts: {
            current: all.filter((d) => d.status !== "replaced").length,
            replaced: all.filter((d) => d.status === "replaced").length,
          },
          pillars: [...new Set(all.map((d) => d.pillar))],
          linkSeconds: LINK_SECONDS,
        } satisfies AcademyDocuments;
      }),

    openAcademyDocument: ({ academyId, documentId, idempotencyKey }) =>
      rt.write("openAcademyDocument", idempotencyKey, () => {
        const caller = rt.caller("academies");
        const a = academy(caller, academyId);
        const doc = documentsOf(caller, a, rt.state).find((d) => d.id === documentId);
        if (!doc) throw new ApiError("not_found", "Not found.");
        if (!doc.canOpen)
          throw new ApiError(
            "failed_precondition",
            "The academy never sent this document.",
            [],
            "not_sent",
          );
        rt.state.documentOpenings.push({
          academy: a.key,
          document: doc.id,
          by: caller.official.key,
          at: LOCAL_NOW,
        });
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "opening",
          what: { key: "document_opened", params: { document: doc.kind } },
          academy: a.key,
        });
        return {
          documentId: doc.id,
          at: caller.world.now,
          lastsSeconds: LINK_SECONDS,
          by: caller.world.officialRef(caller.official.key),
          fileId: storeSystemFile(
            rt,
            "evidence_document",
            `${doc.kind}${doc.version ? `-v${doc.version}` : ""}.pdf`,
            "application/pdf",
            pdfBytes(`${doc.kind}${doc.version ? `, version ${doc.version}` : ""}`, [
              "Sample document of the demonstration.",
              "It stands in for the file the academy sent. No real record, no person, no child.",
            ]),
            [caller.official.id],
          ).id,
        };
      }),

    checkLicenceRegistry: ({ academyId, idempotencyKey }) =>
      rt.write("checkLicenceRegistry", idempotencyKey, () => {
        const caller = rt.caller("academies");
        const a = academy(caller, academyId);
        if (a.licence.status === "applicant")
          throw new ApiError(
            "failed_precondition",
            "No licence is issued yet.",
            [],
            "no_licence_yet",
          );
        rt.state.registryChecks[a.key] = { by: caller.official.key, on: today(caller.world) };
        return { checkedOn: today(caller.world), matches: true };
      }),

    getAcademyFacilities: ({ academyId }) =>
      rt.read("getAcademyFacilities", () => {
        const caller = rt.caller("academies");
        return facilitiesView(caller, academy(caller, academyId), rt.state);
      }),

    getAcademyShared: ({ academyId }) =>
      rt.read("getAcademyShared", () => {
        const caller = rt.caller("academies");
        return sharedView(caller, academy(caller, academyId), rt.state);
      }),

    remindAcademyLink: ({ academyId, idempotencyKey }) =>
      rt.write("remindAcademyLink", idempotencyKey, () => {
        const caller = rt.caller("academies");
        const a = academy(caller, academyId);
        if (!caller.official.can.planLicences)
          throw new ApiError("permission_denied", "Your role cannot send this reminder.");
        const view = sharedView(caller, a, rt.state);
        if (view.link.state !== "waiting")
          throw new ApiError(
            "failed_precondition",
            "The academy has accepted the link.",
            [],
            "already_linked",
          );
        if (!view.can.remind)
          throw new ApiError(
            "failed_precondition",
            "A reminder was already sent today.",
            [],
            "already_reminded",
          );
        rt.state.linkReminders[a.key] = { by: caller.official.key, on: LOCAL_TODAY };
        return { remindedOn: LOCAL_TODAY };
      }),
  };
}

void addDays;
