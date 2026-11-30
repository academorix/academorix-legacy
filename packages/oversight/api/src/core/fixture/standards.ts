import type { AcademyRef, TextRef } from "../../contracts/common";
import type {
  PackChange,
  PackGroup,
  PackPublication,
  PackPublishQuery,
  PackPublishView,
  PackStandardRow,
  RequestPackPublicationInput,
  RuleDraft,
  RuleRow,
  SaveStandardChangeInput,
  RuleView,
  StandardActivity,
  StandardChangeEffect,
  StandardPackCard,
  StandardPackView,
  StandardsApi,
  StandardView,
} from "../../contracts/standards";
import { ApiError } from "../errors";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import { govern, pendingApprovalIdOf, registerApplier, requireNoPending } from "./approvals";
import { refuseAPerson } from "./academy-notes";
import { PACK, REQUIREMENTS, requirementId, STANDARDS, type PackStandard } from "./academies-data";
import {
  LEAF_OFFICE,
  LEAVES,
  LOCAL_NOW,
  LOCAL_TODAY,
  OFFICES,
  PILLARS,
  type OfficeSlot,
} from "./base";
import { caseIdOf } from "./cases";
import { CASE_SEEDS } from "./cases-data";
import { figuresOf } from "./figures";
import { addDays, inReach, notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import {
  BOARD_MEETING,
  BOARD_STANDARD,
  DRAFT,
  DRAFT_CHANGE,
  FOREIGN_PACK,
  GRACE_EFFECT,
  notMetOf,
  OTHER_DRAFTS_IN_REVIEW,
  PACK_FOREIGN_ID,
  PACK_HISTORY,
  PACK_IN_FORCE_ID,
  RULE_DRAFT,
  RULE_KEYS,
  RULES,
  STANDARD_META,
  sumOffices,
  type RuleKey,
} from "./standards-data";
import type { WorldAcademy } from "./world";

/*
 * STANDARDS domain on sample data. A pack is the whole authority's, so the section is given to
 * roles that see all of it; every figure is still cut to the caller's reach (whole offices), and
 * an academy is named only inside it. Nothing here counts children. A change is saved into the
 * draft by one official and published only when a second one approves: the demo keeps both
 * steps in its state, and the version in force is never touched.
 */

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The offices the caller sees whole: figures of this domain are by office. */
const officesOf = (caller: Caller): OfficeSlot[] =>
  OFFICES.filter((o) =>
    LEAVES.filter((l) => LEAF_OFFICE[l] === o).every((l) => caller.official.leaves.includes(l)),
  );

const ref = (a: WorldAcademy): AcademyRef => ({ id: a.id, name: a.name });

const gates = (list: readonly { gate: boolean }[]) => list.filter((s) => s.gate).length;

/** The official who gives the second approval of a pack version. */
const approverOf = (caller: Caller) =>
  caller.world.officials.find((o) => o.can.approveStandards) ?? caller.world.official("chair");

const officialById = (caller: Caller, id: string) => {
  const o = caller.world.officials.find((x) => x.id === id);
  if (!o) throw notFound();
  return caller.world.officialRef(o.key);
};

/**
 * A standard's grace in a pack: the version in force keeps it, the draft of the next version may
 * remove it (`saveStandardChange`). `null` for a standard that has no grace.
 */
export function graceIn(state: FixtureState, key: string, packId: string): "keep" | "none" | null {
  if (key !== BOARD_STANDARD) return null;
  return packId === DRAFT.id ? drafted(state, standardById(key)).grace : "keep";
}

/** What a standard measures, as the facts say it; `null` for a standard that measures nothing. */
export const measureOf = (key: string): TextRef | null =>
  key === BOARD_STANDARD ? text("measure.background_check", { pct: 100 }) : null;

function standardById(id: string): PackStandard {
  const std = STANDARDS.find((s) => s.key === id);
  if (!std) throw notFound();
  return std;
}

/** The draft's value of a standard: the version in force with the saved changes on top. */
function drafted(state: FixtureState, std: PackStandard) {
  const change = state.standardChanges[std.key];
  return {
    gate: change ? change.gate : std.gate,
    grace: change ? change.grace : ("keep" as const),
    renewal:
      std.key === DRAFT_CHANGE.standard ? DRAFT_CHANGE.after : STANDARD_META[std.key]!.renewal,
  };
}

/** Named academies inside reach that do not meet a standard. */
function namedNotMet(caller: Caller, std: PackStandard): WorldAcademy[] {
  const all = caller.world.academies.filter((a) => inReach(caller, a));
  if (std.key === BOARD_STANDARD) return all.filter((a) => a.key === BOARD_MEETING.failed.academy);
  return all.filter((a) =>
    REQUIREMENTS[a.key].open.some((o) => o.standard === std.key && o.status === "needs_academy"),
  );
}

function effectOf(
  caller: Caller,
  std: PackStandard,
  gate: boolean,
  grace: "keep" | "none",
): StandardChangeEffect {
  const { world } = caller;
  const offices = officesOf(caller);
  const office = (o: OfficeSlot) => world.officeOf[o].id;
  const none = {
    wouldMove: 0,
    byOffice: [],
    includes: [],
    more: 0,
    workedOutAt: world.workedOutAt,
  };
  if (!gate) return none;
  if (std.key === BOARD_STANDARD && grace === "none") {
    const includes = GRACE_EFFECT.named
      .map((k) => world.academy(k))
      .filter((a) => inReach(caller, a));
    const wouldMove = sumOffices(GRACE_EFFECT.academies, offices);
    return {
      wouldMove,
      staffInGrace: sumOffices(GRACE_EFFECT.staffInGrace, offices),
      byOffice: offices.map((o) => ({ officeId: office(o), academies: GRACE_EFFECT.academies[o] })),
      includes: includes.map(ref),
      more: Math.max(0, wouldMove - includes.length),
      workedOutAt: world.workedOutAt,
    };
  }
  if (std.gate) return none;
  // A standard that becomes a gate: every academy that does not meet it today would fall.
  const named = namedNotMet(caller, std);
  const per = notMetOf(std.key, false);
  const count = (o: OfficeSlot) =>
    Math.max(per[o], named.filter((a) => LEAF_OFFICE[a.leaf] === o).length);
  const wouldMove = offices.reduce((n, o) => n + count(o), 0);
  return {
    wouldMove,
    byOffice: offices.map((o) => ({ officeId: office(o), academies: count(o) })),
    includes: named.map(ref),
    more: Math.max(0, wouldMove - named.length),
    workedOutAt: world.workedOutAt,
  };
}

const text = (key: string, params?: TextRef["params"]): TextRef =>
  params ? { key, params } : { key };

/** The draft's changes against the version in force: the sample world's one, then the demo's. */
function changesOf(caller: Caller, state: FixtureState): PackChange[] {
  const { world } = caller;
  const offices = officesOf(caller);
  const out: PackChange[] = [
    {
      standardId: DRAFT_CHANGE.standard,
      key: DRAFT_CHANGE.standard,
      titleKey: DRAFT_CHANGE.standard,
      field: "renewal",
      before: text(`renewal.${DRAFT_CHANGE.before}`),
      after: text(`renewal.${DRAFT_CHANGE.after}`),
      effect: text("effect.renew_sooner", {
        academies: sumOffices(DRAFT_CHANGE.academies, offices),
      }),
      why: text(`why.${DRAFT_CHANGE.why.key}`, DRAFT_CHANGE.why.params),
      by: world.officialRef(DRAFT.savedBy),
      at: world.at(DRAFT.savedAt),
    },
  ];
  for (const std of STANDARDS) {
    const change = state.standardChanges[std.key];
    if (!change) continue;
    const base = {
      standardId: std.key,
      key: std.key,
      titleKey: std.key,
      effect: text("effect.would_move", {
        academies: effectOf(caller, std, change.gate, change.grace).wouldMove,
      }),
      why: { typed: change.why },
      by: officialById(caller, change.by),
      at: change.at,
    };
    if (change.gate !== std.gate)
      out.push({
        ...base,
        field: "gate",
        before: text(std.gate ? "gate.yes" : "gate.no"),
        after: text(change.gate ? "gate.yes" : "gate.no"),
      });
    if (change.grace === "none")
      out.push({ ...base, field: "grace", before: text("grace.keep"), after: text("grace.none") });
  }
  return out;
}

function publicationOf(caller: Caller, state: FixtureState): PackPublication | undefined {
  const p = state.packPublication;
  if (!p) return undefined;
  return {
    status: p.status,
    takesEffect: p.takesEffect,
    graceDays: p.graceDays,
    graceEnds: addDays(p.takesEffect, p.graceDays),
    noticeOn: p.noticeOn,
    askedBy: officialById(caller, p.askedBy),
    askedAt: p.askedAt,
    approver: p.approvedBy
      ? officialById(caller, p.approvedBy)
      : caller.world.officialRef(approverOf(caller).key),
    approvedAt: p.approvedAt,
  };
}

function cards(caller: Caller, state: FixtureState): StandardPackCard[] {
  const { world, official } = caller;
  const offices = officesOf(caller);
  const academies = figuresOf(official.leaves).academies;
  const changes = changesOf(caller, state);
  const last = changes.reduce((x, y) => (y.at > x.at ? y : x));
  const publication = state.packPublication;
  return [
    {
      id: PACK_IN_FORCE_ID,
      name: world.def.law.pack,
      version: PACK.version,
      status: "in_force",
      inForceFrom: PACK.inForceFrom,
      standards: STANDARDS.length,
      pillars: PILLARS.length,
      gates: gates(STANDARDS),
      academies,
    },
    {
      id: DRAFT.id,
      name: world.def.law.pack,
      version: DRAFT.version,
      status: publication?.status ?? "draft",
      takesEffect: publication?.takesEffect ?? DRAFT.takesEffect,
      standards: STANDARDS.length,
      pillars: PILLARS.length,
      gates: STANDARDS.filter((s) => drafted(state, s).gate).length,
      academies,
      changes: changes.length,
      savedAt: last.at,
      savedBy: last.by,
    },
    {
      id: PACK_FOREIGN_ID,
      name: world.def.standards.foreignPack.name,
      version: FOREIGN_PACK.version,
      status: "foreign",
      inForceFrom: FOREIGN_PACK.inForceFrom,
      standards: FOREIGN_PACK.standards.length,
      gates: gates(FOREIGN_PACK.standards),
      academies: sumOffices(FOREIGN_PACK.academies, offices),
      owner: world.def.standards.foreignPack.owner,
      sport: FOREIGN_PACK.sport,
    },
  ];
}

export function packView(caller: Caller, state: FixtureState, packId: string): StandardPackView {
  const { world, official } = caller;
  const card = cards(caller, state).find((c) => c.id === packId);
  if (!card) throw notFound();
  const none = { draftChange: false, publish: false, approve: false };

  if (card.status === "foreign") {
    const rows: PackStandardRow[] = FOREIGN_PACK.standards.map((s) => ({
      id: s.key,
      key: s.key,
      titleKey: s.key,
      source: s.source,
      renewal: s.renewal,
      weight: null,
      gate: s.gate,
      verifiers: s.verifiers,
      changed: false,
      canOpen: false,
    }));
    return {
      workedOutAt: world.workedOutAt,
      pack: card,
      points: null,
      groups: [{ pillar: null, weight: null, gates: gates(rows), standards: rows }],
      foreign: {
        owner: world.def.standards.foreignPack.owner,
        contact: {
          name: world.def.standards.foreignPack.contact,
          role: text("role.technical_director"),
        },
        countsInScore: false,
      },
      can: none,
    };
  }

  const isDraft = packId === DRAFT.id;
  const changes = isDraft ? changesOf(caller, state) : [];
  const changedKeys = new Set(changes.map((c) => c.key));
  const groups: PackGroup[] = PILLARS.map((p) => {
    const standards = STANDARDS.filter((s) => s.pillar === p.key).map((s): PackStandardRow => {
      const now = isDraft ? drafted(state, s) : null;
      return {
        id: s.key,
        key: s.key,
        titleKey: s.key,
        source: s.source,
        renewal: now?.renewal ?? STANDARD_META[s.key]!.renewal,
        weight: s.weight,
        gate: now?.gate ?? s.gate,
        verifiers: STANDARD_META[s.key]!.verifiers,
        changed: changedKeys.has(s.key),
        canOpen: true,
      };
    });
    return { pillar: p.key, weight: p.weight, gates: gates(standards), standards };
  });
  const publication = publicationOf(caller, state);
  const open = !publication;
  return {
    workedOutAt: world.workedOutAt,
    pack: card,
    points: PILLARS.reduce((n, p) => n + p.weight, 0),
    groups,
    draft: isDraft
      ? {
          changes,
          unchanged: STANDARDS.length - changedKeys.size,
          against: PACK.version,
        }
      : undefined,
    publication: isDraft ? publication : undefined,
    can: {
      draftChange: official.can.draftStandards && open,
      publish: isDraft && official.can.draftStandards && open,
      approve:
        isDraft &&
        official.can.approveStandards &&
        publication?.status === "awaiting_approval" &&
        state.packPublication?.askedBy !== official.id,
    },
  };
}

function standardView(
  caller: Caller,
  state: FixtureState,
  id: string,
  nowMs?: number,
): StandardView {
  const { world, official } = caller;
  const std = standardById(id);
  const meta = STANDARD_META[std.key]!;
  const offices = officesOf(caller);
  const f = figuresOf(official.leaves);
  const board = std.key === BOARD_STANDARD;
  const pillar = PILLARS.find((p) => p.key === std.pillar)!;

  // How academies meet it: by office, the named ones first.
  const named = namedNotMet(caller, std);
  const per = notMetOf(std.key, std.gate);
  const notMetIn = (o: OfficeSlot) =>
    Math.max(per[o], named.filter((a) => LEAF_OFFICE[a.leaf] === o).length);
  const notMet = offices.reduce((n, o) => n + notMetIn(o), 0);
  const moreNotMet = offices
    .map((o) => ({
      officeId: world.officeOf[o].id,
      academies: notMetIn(o) - named.filter((a) => LEAF_OFFICE[a.leaf] === o).length,
    }))
    .filter((x) => x.academies > 0);
  const beforeFirstReport = sumOffices(BOARD_MEETING.beforeFirstReport, offices);
  const notKnown = f.applicants + beforeFirstReport;
  const seesCases = official.can.sections.includes("cases");
  const example = world.academy("elite");
  const open = REQUIREMENTS.elite.open.find((o) => o.standard === std.key);
  const change = state.standardChanges[std.key];
  const publication = state.packPublication;

  const activity: StandardActivity[] = [];
  if (publication?.status === "published" && publication.approvedAt)
    activity.push({
      id: "published",
      kind: "published",
      at: publication.approvedAt,
      by: officialById(caller, publication.askedBy),
      approvedBy: officialById(caller, publication.approvedBy!),
      params: { version: DRAFT.version, date: publication.takesEffect },
    });
  if (publication)
    activity.push({
      id: "publication_requested",
      kind: "publication_requested",
      at: publication.askedAt,
      by: officialById(caller, publication.askedBy),
      params: { version: DRAFT.version },
    });
  if (change)
    activity.push({
      id: "draft_changed",
      kind: "draft_changed",
      at: change.at,
      by: officialById(caller, change.by),
      params: { version: DRAFT.version },
    });
  activity.push({
    id: "draft_started",
    kind: "draft_started",
    at: world.at(DRAFT.savedAt),
    by: world.officialRef(DRAFT.savedBy),
    params: { version: DRAFT.version },
  });
  if (board && named.length)
    activity.push({
      id: "gate_failed",
      kind: "gate_failed",
      at: BOARD_MEETING.failed.since,
      by: world.officialRef(BOARD_MEETING.failed.foundBy),
      academy: ref(named[0]!),
    });
  activity.push({
    id: "v3",
    kind: "version_in_force",
    at: PACK.inForceFrom,
    by: world.officialRef("licensing"),
    approvedBy: world.officialRef("chair"),
    params: { version: PACK.version },
    note: board ? text("note.v3_gate_volunteers") : undefined,
  });
  if (board)
    activity.push({
      id: "v2",
      kind: "version_in_force",
      at: PACK_HISTORY[1].from,
      params: { version: PACK_HISTORY[1].version },
    });

  return {
    revision: revisionOf(state, `standard:${std.key}`),
    id: std.key,
    key: std.key,
    titleKey: std.key,
    workedOutAt: world.workedOutAt,
    pendingApprovalId: pendingApprovalIdOf(state, "standard", std.key, nowMs),
    pack: {
      id: PACK_IN_FORCE_ID,
      version: PACK.version,
      inForceFrom: PACK.inForceFrom,
      standards: STANDARDS.length,
    },
    position: STANDARDS.indexOf(std) + 1,
    pillar: std.pillar,
    weight: std.weight,
    pillarWeight: pillar.weight,
    gate: std.gate,
    source: std.source,
    renewal: meta.renewal,
    verifiers: meta.verifiers,
    facts: {
      asks: text(`asks.${std.key}`),
      appliesTo: text(board ? "applies.everyone_with_children" : "applies.all"),
      measure: board ? text("measure.background_check", { pct: 100 }) : undefined,
      grace: board ? text("grace.new_staff", { days: 14 }) : undefined,
      legal: std.article ? world.def.law.articles[std.article] : undefined,
      reuse: board
        ? [
            { key: "people.coach_register", titleKey: "people.coach_register", foreign: false },
            { key: "swim.coach_licence", titleKey: "swim.coach_licence", foreign: true },
          ]
        : [],
    },
    example: inReach(caller, example)
      ? {
          academy: ref(example),
          status: open?.status ?? "approved",
          detail: board
            ? { key: "valid_of", params: { met: 14, of: 14 } }
            : open?.detail
              ? { key: open.detail.key, params: open.detail.params }
              : undefined,
        }
      : null,
    meeting: {
      academies: f.academies,
      met: f.academies - notMet - notKnown,
      notMet,
      notKnown,
      notMetAcademies: named.map((a) => {
        const seed = CASE_SEEDS.find(
          (c) => c.academy === a.key && c.standard === std.key && !c.closedOn,
        );
        return {
          academy: ref(a),
          requirementId: requirementId(a.id, std.key),
          since: board ? BOARD_MEETING.failed.since : undefined,
          caseId: seed && seesCases ? caseIdOf(world, seed) : undefined,
          appealOpen: seed && seesCases ? seed.appeal?.status === "in_progress" : undefined,
          band: a.band,
          score: a.score,
        };
      }),
      moreNotMet,
      moreNotMetTotal: moreNotMet.reduce((n, o) => n + o.academies, 0),
      notKnownWhy: { applicants: f.applicants, beforeFirstReport },
    },
    activity,
    comparison: board
      ? {
          from: {
            version: PACK_HISTORY[1].version,
            inForceFrom: PACK_HISTORY[1].from,
            to: PACK_HISTORY[1].to,
          },
          to: { version: PACK.version, inForceFrom: PACK.inForceFrom },
          rows: ["who_counts", "measure", "gate", "evidence", "weight", "grace"].map((field) => ({
            field,
            before: text(`cmp.${field}.before`),
            after: text(field === "grace" ? "cmp.grace.before" : `cmp.${field}.after`),
            changed: field !== "grace",
          })),
        }
      : null,
    draft: {
      packId: DRAFT.id,
      version: DRAFT.version,
      hasGrace: board,
      change: change
        ? {
            gate: change.gate,
            grace: change.grace,
            why: change.why,
            by: officialById(caller, change.by),
            at: change.at,
          }
        : null,
      noticeDays: DRAFT.minNoticeDays,
    },
    can: { draftChange: official.can.draftStandards && !publication },
  };
}

function publishView(
  caller: Caller,
  state: FixtureState,
  query: PackPublishQuery = {},
): PackPublishView {
  const { world, official } = caller;
  const offices = officesOf(caller);
  const f = figuresOf(official.leaves);
  const card = cards(caller, state).find((c) => c.id === DRAFT.id)!;
  const changes = changesOf(caller, state);
  const publication = publicationOf(caller, state);
  const takesEffect = query.takesEffect ?? publication?.takesEffect ?? DRAFT.takesEffect;
  const graceDays = query.graceDays ?? publication?.graceDays ?? DRAFT.graceDays;
  const noticeOn = query.noticeOn ?? publication?.noticeOn ?? LOCAL_TODAY;
  const noticeDays = days(noticeOn, takesEffect);
  const earliest = addDays(noticeOn, DRAFT.minNoticeDays);
  const tooSoon = takesEffect < earliest;
  const staffDue = sumOffices(DRAFT_CHANGE.staffDue, offices);
  const approver = approverOf(caller);
  const pct = (n: number) => Math.round((n / f.staff.of) * 100);
  return {
    pack: card,
    against: PACK.version,
    revision: revisionOf(state, "pack-draft"),
    changes,
    unchanged: STANDARDS.length - new Set(changes.map((c) => c.key)).size,
    today: LOCAL_TODAY,
    rules: { minNoticeDays: DRAFT.minNoticeDays, graceDays: DRAFT.graceChoices },
    plan: {
      takesEffect,
      graceDays,
      graceEnds: addDays(takesEffect, graceDays),
      noticeOn,
      noticeDays,
      earliest,
      tooSoon,
      labelDays: DRAFT.labelDays,
    },
    notice: {
      academies: f.academies,
      languages: world.profile.languages,
      lines: changes.map((c) => ({
        titleKey: c.titleKey,
        text:
          c.field === "renewal"
            ? text("notice.training_every_year")
            : c.field === "gate"
              ? text(c.after.key === "gate.yes" ? "notice.gate_on" : "notice.gate_off")
              : text("notice.grace_none"),
      })),
    },
    predicted: {
      academies: sumOffices(DRAFT_CHANGE.academies, offices),
      staffDue,
      coverageNowPct: pct(f.trained),
      coverageAfterPct: pct(f.trained - staffDue),
      workedOutAt: world.workedOutAt,
    },
    approver: world.officialRef(approver.key),
    approverRole: approver.role,
    askedBy: publication?.askedBy ?? null,
    checks: [
      { key: "notice", passed: !tooSoon, value: text("check.days", { days: noticeDays }) },
      { key: "grace", passed: graceDays > 0, value: text("check.days", { days: graceDays }) },
      {
        key: "verifier",
        passed: true,
        value: text("check.of", { met: STANDARDS.length, of: STANDARDS.length }),
      },
      { key: "languages", passed: true },
      { key: "no_child_record", passed: true, value: text("check.counts_only") },
    ],
    publication: publication ?? null,
    can: {
      publish: official.can.draftStandards && !publication,
      approve:
        official.can.approveStandards &&
        publication?.status === "awaiting_approval" &&
        state.packPublication?.askedBy !== official.id,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Rulebook
// ---------------------------------------------------------------------------------------------

const ruleKeyOf = (id: string): RuleKey => {
  const key = RULE_KEYS.find((k) => RULES[k].id === id);
  if (!key) throw notFound();
  return key;
};

function ruleRow(caller: Caller, state: FixtureState, key: RuleKey): RuleRow {
  const seed = RULES[key];
  const f = figuresOf(caller.official.leaves);
  const academies =
    seed.reach === "all"
      ? f.academies
      : seed.reach === "licensed"
        ? f.licensed
        : sumOffices(seed.reach, officesOf(caller));
  const drafting = key === RULE_DRAFT.rule && state.ruleDrafts[key]?.status !== "discarded";
  return {
    id: seed.id,
    titleKey: key,
    standards: seed.standards,
    since: seed.since,
    version: seed.version,
    appliesTo: {
      academies,
      scope: text(`applies.${seed.scope.key}`, seed.scope.params),
    },
    status: drafting ? "draft" : seed.status,
    draftVersion: drafting ? RULE_DRAFT.version : undefined,
  };
}

function ruleDraft(caller: Caller, state: FixtureState): RuleDraft {
  const { world, official } = caller;
  const offices = officesOf(caller);
  const f = figuresOf(official.leaves);
  const sent = state.ruleDrafts[RULE_DRAFT.rule];
  const [changed, added] = world.def.standards.rulebook.draftArticles;
  return {
    version: RULE_DRAFT.version,
    against: RULE_DRAFT.against,
    status: sent?.status === "sent" ? "sent" : "draft",
    changes: [
      {
        article: changed,
        kind: "changed",
        text: text("change.r12_under8"),
        before: RULE_DRAFT.under8.before,
        after: RULE_DRAFT.under8.after,
      },
      { article: added, kind: "new", text: text("change.r12_below_ten_minutes") },
    ],
    impact: {
      academies: f.licensed,
      wouldFall: sumOffices(RULE_DRAFT.wouldFall, offices),
      noticeDays: RULE_DRAFT.noticeDays,
      appliesFrom: RULE_DRAFT.appliesFrom,
      byOffice: offices.map((o) => ({
        officeId: world.officeOf[o].id,
        academies: RULE_DRAFT.wouldFall[o],
        ofAcademies: figuresOf(LEAVES.filter((l) => LEAF_OFFICE[l] === o)).academies,
        sessions: RULE_DRAFT.sessions[o],
        ofSessions: RULE_DRAFT.ofSessions[o],
      })),
    },
    approval: [
      { step: "drafted", by: world.officialRef(RULE_DRAFT.draftedBy), on: RULE_DRAFT.draftedOn },
      { step: "reviewed", by: world.officialRef(RULE_DRAFT.reviewedBy), on: RULE_DRAFT.reviewedOn },
      ...(sent?.status === "sent"
        ? [{ step: "sent" as const, by: officialById(caller, sent.by), on: sent.on }]
        : []),
      { step: "waiting", by: world.officialRef(RULE_DRAFT.approver) },
    ],
    can: {
      send: official.can.draftStandards && sent?.status !== "sent",
      discard: official.can.draftStandards && sent?.status !== "sent",
    },
  };
}

function ruleView(caller: Caller, state: FixtureState, id: string): RuleView {
  const { world } = caller;
  const key = ruleKeyOf(id);
  const seed = RULES[key];
  const row = ruleRow(caller, state, key);
  const drafting = row.status === "draft";
  return {
    ...row,
    summary: text(`summary.${key}`),
    legal: world.def.standards.rulebook.legal[key],
    packVersion: PACK.version,
    applies: seed.applies.map((a) => text(`applies.${a.key}`, a.params)),
    split: seed.split ? text(`applies.${seed.split.key}`, seed.split.params) : undefined,
    versions: [
      ...(drafting
        ? [
            {
              version: RULE_DRAFT.version,
              title: text(`version.${RULE_DRAFT.title}`, {
                age: RULE_DRAFT.under8.age,
                count: RULE_DRAFT.under8.after,
              }),
              status: "draft" as const,
              from: RULE_DRAFT.draftedOn,
            },
          ]
        : []),
      ...seed.versions.map((v, i) => ({
        version: v.version,
        title: text(`version.${v.title}`),
        status:
          i > 0
            ? ("past" as const)
            : seed.status === "upcoming"
              ? ("upcoming" as const)
              : ("current" as const),
        from: v.from,
        to: v.to,
        approvedBy: i === 0 ? world.officialRef("chair") : undefined,
      })),
    ],
    draft: drafting ? ruleDraft(caller, state) : null,
  };
}

export function standardsFixture(rt: FixtureRuntime): StandardsApi {
  const drafter = () => {
    const caller = rt.caller("standards");
    if (!caller.official.can.draftStandards)
      throw new ApiError("permission_denied", "Your role does not include changing standards.");
    return caller;
  };
  const draftOpen = () => {
    if (rt.state.packPublication)
      throw new ApiError(
        "failed_precondition",
        "The draft was sent for publication and cannot be changed.",
        [],
        "publication_pending",
      );
  };

  /** Everything that can refuse a change of a standard, in the contract's order. Writes nothing. */
  const prepareChange = (
    caller: Caller,
    input: Omit<SaveStandardChangeInput, "idempotencyKey">,
    checkToken: boolean,
  ) => {
    const { standardId, gate, grace, why, revision } = input;
    const std = standardById(standardId);
    if (checkToken) checkRevision(rt.state, `standard:${std.key}`, revision);
    draftOpen();
    const reason = typeof why === "string" ? why.trim() : "";
    refuseAPerson("why", reason);
    if (grace !== "keep" && grace !== "none")
      throw new ApiError("invalid_argument", "Choose a grace.", [
        { field: "grace", message: "Choose a grace." },
      ]);
    if (grace === "none" && std.key !== BOARD_STANDARD)
      throw new ApiError("invalid_argument", "This standard has no grace to remove.", [
        { field: "grace", message: "This standard has no grace to remove." },
      ]);
    if (reason.length < 10 || reason.length > 500)
      throw new ApiError("invalid_argument", "Say why, in 10 to 500 characters.", [
        { field: "why", message: "Say why, in 10 to 500 characters." },
      ]);
    const same = (gate === true) === std.gate && grace === "keep";
    if (same && !rt.state.standardChanges[std.key])
      throw new ApiError(
        "invalid_argument",
        "Nothing differs from the version in force.",
        [],
        "nothing_changed",
      );
    requireNoPending(rt, "standard", std.key);
    return { std, gate: gate === true, grace, reason, same };
  };

  /** Saves the change into the draft (the one place a standard's draft changes). */
  const commitChange = (caller: Caller, c: ReturnType<typeof prepareChange>) => {
    const next = { ...rt.state.standardChanges };
    // Back to the version in force: the change leaves the draft.
    if (c.same) delete next[c.std.key];
    else
      next[c.std.key] = {
        gate: c.gate,
        grace: c.grace,
        why: c.reason,
        by: caller.official.id,
        at: caller.world.at(LOCAL_NOW),
      };
    rt.state.standardChanges = next;
    bumpRevision(rt.state, `standard:${c.std.key}`);
    // The draft of the next pack changed, so a publication asked for from an older view is stale.
    bumpRevision(rt.state, "pack-draft");
    return standardView(caller, rt.state, c.std.key, rt.nowMs());
  };

  /** Everything that can refuse the first approval of a publication. Writes nothing. */
  const prepareAsk = (
    caller: Caller,
    input: Omit<RequestPackPublicationInput, "idempotencyKey">,
    checkToken: boolean,
  ) => {
    const { revision, takesEffect, graceDays, noticeOn } = input;
    draftOpen();
    const view = publishView(caller, rt.state, { takesEffect, graceDays, noticeOn });
    if (checkToken && revision !== view.revision)
      throw new ApiError("aborted", "The draft changed. Reload it and try again.");
    const fields = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(takesEffect ?? "") || view.plan.tooSoon)
      fields.push({ field: "takesEffect", message: "The date is too soon after the notice." });
    if (!DRAFT.graceChoices.includes(graceDays as (typeof DRAFT.graceChoices)[number]))
      fields.push({ field: "graceDays", message: "Choose a grace from the list." });
    if (view.plan.noticeOn < LOCAL_TODAY)
      fields.push({ field: "noticeOn", message: "The notice cannot be in the past." });
    if (fields.length)
      throw new ApiError("invalid_argument", "Check the dates.", fields, "notice_too_short");
    requireNoPending(rt, "pack", DRAFT.id);
    return { takesEffect, graceDays, noticeOn: view.plan.noticeOn };
  };

  /** Records the first approval (the one place a publication is asked for). */
  const commitAsk = (caller: Caller, c: ReturnType<typeof prepareAsk>) => {
    rt.state.packPublication = {
      status: "awaiting_approval",
      takesEffect: c.takesEffect,
      graceDays: c.graceDays,
      noticeOn: c.noticeOn,
      askedBy: caller.official.id,
      askedAt: caller.world.at(LOCAL_NOW),
    };
    return publishView(caller, rt.state);
  };

  // What the approvals engine runs, once, when the last approver says yes: the same checks and the
  // same write, as the official who asked, against the draft as it stands then.
  registerApplier(
    rt,
    "saveStandardChange",
    (caller, payload: Omit<SaveStandardChangeInput, "idempotencyKey">) =>
      commitChange(caller, prepareChange(caller, { ...payload, revision: undefined }, false)),
  );
  registerApplier(
    rt,
    "requestPackPublication",
    (caller, payload: Omit<RequestPackPublicationInput, "idempotencyKey">) =>
      commitAsk(caller, prepareAsk(caller, payload, false)),
  );

  return {
    listStandardPacks: () =>
      rt.read("listStandardPacks", () => {
        const caller = rt.caller("standards");
        return {
          workedOutAt: caller.world.workedOutAt,
          packs: cards(caller, rt.state),
          rules: RULE_KEYS.length,
        };
      }),

    getStandardPack: ({ packId }) =>
      rt.read("getStandardPack", () => packView(rt.caller("standards"), rt.state, packId)),

    getStandard: ({ standardId }) =>
      rt.read("getStandard", () =>
        standardView(rt.caller("standards"), rt.state, standardId, rt.nowMs()),
      ),

    getStandardChangeEffect: ({ standardId, gate, grace }) =>
      rt.read("getStandardChangeEffect", () => {
        const caller = drafter();
        return effectOf(caller, standardById(standardId), gate === true, grace);
      }),

    saveStandardChange: ({ idempotencyKey, ...input }) =>
      rt.write("saveStandardChange", idempotencyKey, () => {
        const caller = drafter();
        const checked = prepareChange(caller, input, true);
        // An added chain may govern changes to a standard: the change then waits, the draft is as it was.
        const held = govern(rt, caller, {
          governs: "change_standard",
          action: { kind: "change_standard" },
          subject: { kind: "standard", id: checked.std.key },
          method: "saveStandardChange",
          payload: input,
          note: checked.reason,
        });
        if (held) return held;
        return commitChange(caller, checked);
      }),

    getPackPublish: (query) =>
      rt.read("getPackPublish", () => publishView(rt.caller("standards"), rt.state, query)),

    requestPackPublication: ({ idempotencyKey, ...input }) =>
      rt.write("requestPackPublication", idempotencyKey, () => {
        const caller = drafter();
        const checked = prepareAsk(caller, input, true);
        // An added chain may govern publication: the first approval then waits for it.
        const held = govern(rt, caller, {
          governs: "publish_pack",
          action: { kind: "publish_pack" },
          subject: { kind: "pack", id: DRAFT.id },
          method: "requestPackPublication",
          payload: input,
        });
        if (held) return held;
        return commitAsk(caller, checked);
      }),

    approvePackPublication: ({ idempotencyKey }) =>
      rt.write("approvePackPublication", idempotencyKey, () => {
        const caller = rt.caller("standards");
        if (!caller.official.can.approveStandards)
          throw new ApiError("permission_denied", "Your role does not include this approval.");
        const p = rt.state.packPublication;
        if (!p || p.status !== "awaiting_approval")
          throw new ApiError(
            "failed_precondition",
            "Nothing is waiting for approval.",
            [],
            "nothing_to_approve",
          );
        if (p.askedBy === caller.official.id)
          throw new ApiError(
            "failed_precondition",
            "A second official must approve.",
            [],
            "same_approver",
          );
        rt.state.packPublication = {
          ...p,
          status: "published",
          approvedBy: caller.official.id,
          approvedAt: caller.world.at(LOCAL_NOW),
        };
        return publishView(caller, rt.state);
      }),

    getRulebook: () =>
      rt.read("getRulebook", () => {
        const caller = rt.caller("standards");
        const rules = RULE_KEYS.map((k) => ruleRow(caller, rt.state, k));
        return {
          workedOutAt: caller.world.workedOutAt,
          rules,
          draftsInReview: OTHER_DRAFTS_IN_REVIEW + rules.filter((r) => r.status === "draft").length,
          legalSource: caller.world.def.standards.rulebook.source,
          packs: 2,
        };
      }),

    getRule: ({ ruleId }) =>
      rt.read("getRule", () => ruleView(rt.caller("standards"), rt.state, ruleId)),

    sendRuleDraft: ({ ruleId, idempotencyKey }) =>
      rt.write("sendRuleDraft", idempotencyKey, () => {
        const caller = drafter();
        const view = ruleView(caller, rt.state, ruleId);
        if (!view.draft?.can.send)
          throw new ApiError("failed_precondition", "No draft to send.", [], "no_draft");
        rt.state.ruleDrafts = {
          ...rt.state.ruleDrafts,
          [ruleKeyOf(ruleId)]: { status: "sent", by: caller.official.id, on: LOCAL_TODAY },
        };
        return ruleView(caller, rt.state, ruleId);
      }),

    discardRuleDraft: ({ ruleId, idempotencyKey }) =>
      rt.write("discardRuleDraft", idempotencyKey, () => {
        const caller = drafter();
        const view = ruleView(caller, rt.state, ruleId);
        if (!view.draft?.can.discard)
          throw new ApiError("failed_precondition", "No draft to discard.", [], "no_draft");
        rt.state.ruleDrafts = {
          ...rt.state.ruleDrafts,
          [ruleKeyOf(ruleId)]: { status: "discarded", by: caller.official.id, on: LOCAL_TODAY },
        };
        return ruleView(caller, rt.state, ruleId);
      }),
  };
}
