import type { StandardSource } from "../contracts/academies";
import type { OfficialRef, TextRef } from "../contracts/common";
import type {
  EvidenceApi,
  EvidenceDecision,
  EvidenceDocumentView,
  EvidenceField,
  EvidenceItem,
  EvidenceList,
  EvidenceOpening,
  EvidenceQuery,
  EvidenceRow,
  EvidenceStatus,
  EvidenceValue,
} from "../contracts/evidence";
import { ApiError } from "../core/errors";
import { pdfBytes } from "../core/pdf";
import { storeSystemFile } from "./files";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import { decodeCursor, encodeCursor } from "./paging";
import { refuseAPerson } from "./academy-notes";
import { standardOf } from "./academies-data";
import { LOCAL_NOW, LOCAL_TODAY, PILLARS, type OfficialKey } from "./base";
import {
  demoDecision,
  EVIDENCE_SEEDS,
  evidenceLeaf,
  evidenceOverTarget,
  evidenceStatus,
  evidenceWaiting,
  LINK_SECONDS,
  minutesBetween,
  OPENING_SEEDS,
  overTarget,
  TARGET_DAYS,
  WEEK_DECIDED,
  WEEK_ON_TIME,
  WEEK_REVIEWERS,
  wholeOfficesIn,
  type EvidenceSeed,
} from "./evidence-data";
import { academyInitials, inReach, notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";

/*
 * EVIDENCE domain on sample data. An item belongs to its academy: outside the caller's reach it
 * is `not_found`, the same as an id that does not exist. A document is never part of a read: it
 * opens through `openEvidenceDocument` (a signed link of a few minutes, every opening recorded),
 * and the fixture, which holds no file, answers a sample first page. A decision changes the
 * academy's requirement and the queue's count for real (./evidence-data.ts).
 */

const text = (key: string, params?: TextRef["params"]): TextRef =>
  params ? { key, params } : { key };

const OUTCOME: Record<EvidenceDecision, Exclude<EvidenceStatus, "waiting" | "returned_unread">> = {
  approve: "approved",
  ask_again: "asked_again",
  reject: "rejected",
  escalate: "escalated",
};

const sourceOf = (seed: EvidenceSeed): StandardSource =>
  seed.source ?? standardOf(seed.standard).source;

/** The named items inside the caller's reach. */
const inView = (caller: Caller) =>
  EVIDENCE_SEEDS.filter((s) => inReach(caller, caller.world.academy(s.academy)));

function find(caller: Caller, id: string): EvidenceSeed {
  const seed = inView(caller).find((s) => s.id === id);
  if (!seed) throw notFound();
  return seed;
}

/** Oldest first; among items that wait the same time, the safety ones first. */
const queueOrder = (x: EvidenceSeed, y: EvidenceSeed) =>
  x.sentAt.localeCompare(y.sentAt) || Number(Boolean(y.safety)) - Number(Boolean(x.safety));

const official = (caller: Caller, key: OfficialKey | null): OfficialRef | null =>
  key ? caller.world.officialRef(key) : null;

function byId(caller: Caller, id: string): OfficialRef {
  const o = caller.world.officials.find((x) => x.id === id);
  if (!o) throw notFound();
  return caller.world.officialRef(o.key);
}

function decisionsFor(caller: Caller, status: EvidenceStatus): EvidenceDecision[] {
  const can = caller.official.can;
  if (!can.reviewEvidence) return [];
  if (status === "waiting")
    // Whoever resolves escalations has nobody to escalate to.
    return can.resolveEscalatedEvidence
      ? ["approve", "ask_again", "reject"]
      : ["approve", "ask_again", "reject", "escalate"];
  if (status === "escalated" && can.resolveEscalatedEvidence)
    return ["approve", "ask_again", "reject"];
  return [];
}

function row(caller: Caller, state: FixtureState, seed: EvidenceSeed): EvidenceRow {
  const { world } = caller;
  const a = world.academy(seed.academy);
  const std = standardOf(seed.standard);
  const status = evidenceStatus(state, seed);
  const demo = demoDecision(state, seed.id);
  const decided = demo
    ? { at: demo.at, by: byId(caller, demo.by) }
    : seed.seedStatus
      ? { at: world.at(seed.seedStatus.at), by: official(caller, seed.seedStatus.by) ?? undefined }
      : undefined;
  return {
    id: seed.id,
    academy: { id: a.id, name: a.name },
    initials: academyInitials(a.name.en),
    officeId: a.officeId,
    standardKey: seed.standard,
    pillar: std.pillar,
    gate: std.gate,
    context: seed.context
      ? text(
          `context.${seed.context.key}`,
          seed.context.key === "application" ? { number: a.licence.number } : seed.context.params,
        )
      : undefined,
    branch: seed.branch === undefined ? undefined : a.branches[seed.branch]?.name,
    source: sourceOf(seed),
    safety: Boolean(seed.safety),
    selfDeclared: Boolean(seed.selfDeclared),
    sentAt: world.at(seed.sentAt),
    waitingMinutes: minutesBetween(seed.sentAt, LOCAL_NOW),
    overTarget: status === "waiting" && overTarget(seed, LOCAL_NOW),
    reviewer: official(caller, seed.reviewer),
    status,
    decidedAt: status === "waiting" ? undefined : decided?.at,
    decidedBy: status === "waiting" || status === "escalated" ? undefined : decided?.by,
    canReview: decisionsFor(caller, status).length > 0,
  };
}

/** What the academy entered with the item. */
function entered(caller: Caller, seed: EvidenceSeed): EvidenceField[] {
  const { world } = caller;
  const a = world.academy(seed.academy);
  const out: EvidenceField[] = [
    { key: "sent", value: { kind: "instant", at: world.at(seed.sentAt) } },
    { key: "sent_by", value: { kind: "text", text: text(`by.owner_${a.reportsThrough}`) } },
  ];
  if (seed.for === "licence_renewal" && a.licence.validTo)
    out.push({
      key: "for",
      value: {
        kind: "text",
        text: text("for.licence_renewal", { number: a.licence.number, date: a.licence.validTo }),
      },
    });
  if (seed.for === "application")
    out.push({
      key: "for",
      value: { kind: "text", text: text("for.application", { number: a.licence.number }) },
    });
  if (seed.id === "ev_06")
    out.push(
      { key: "insurer", value: { kind: "name", name: world.def.standards.insurer } },
      { key: "policy", value: { kind: "masked", last4: "4471" } },
      { key: "cover", value: { kind: "period", from: "2026-12-01", to: "2027-11-30" } },
      {
        key: "activities",
        value: { kind: "text", text: text("activities.athletics_trail", { from: 6, to: 17 }) },
      },
      {
        key: "public_liability",
        value: { kind: "money", minor: 500_000_000, currency: world.profile.fineCurrency },
      },
    );
  else if (seed.file) out.push({ key: "file", value: { kind: "reference", ref: seed.file.name } });
  return out;
}

function checks(seed: EvidenceSeed): { key: string; detail?: EvidenceValue }[] {
  const byHand: EvidenceValue = { kind: "text", text: text("check.by_hand") };
  if (seed.id === "ev_06")
    return [
      { key: "insurer_listed", detail: byHand },
      {
        key: "cover_past_licence",
        detail: { kind: "period", from: "2026-12-01", to: "2027-11-30" },
      },
      { key: "activities_covered" },
      { key: "covers_minors", detail: { kind: "text", text: text("ages", { from: 6, to: 17 }) } },
      { key: "pages_readable" },
    ];
  switch (sourceOf(seed)) {
    case "registry":
      return [{ key: "reference_matches", detail: byHand }, { key: "in_date" }];
    case "declaration":
      return [{ key: "signed_by_owner" }, { key: "published_where_said" }];
    case "document":
      return [{ key: "names_academy" }, { key: "in_date" }, { key: "pages_readable" }];
    default:
      return [{ key: "pages_readable" }];
  }
}

function item(caller: Caller, state: FixtureState, seed: EvidenceSeed): EvidenceItem {
  const { world } = caller;
  const a = world.academy(seed.academy);
  const std = standardOf(seed.standard);
  const base = row(caller, state, seed);
  const demo = demoDecision(state, seed.id);
  const waiting = inView(caller)
    .filter((s) => evidenceStatus(state, s) === "waiting")
    .sort(queueOrder);
  const at = waiting.indexOf(seed);
  const neighbour = (s: EvidenceSeed | undefined) =>
    s ? { id: s.id, academy: row(caller, state, s).academy } : null;
  const decided = base.status !== "waiting" && base.status !== "escalated";
  return {
    ...base,
    revision: revisionOf(state, `evidence:${seed.id}`),
    document: text(`document.${seed.document}`),
    // A document returned unread is taken out of the authority's store.
    file: base.status === "returned_unread" ? null : seed.file,
    areaId: a.areaId,
    place: a.place,
    reportsThrough: a.reportsThrough,
    weight: std.weight,
    pillarWeight: PILLARS.find((p) => p.key === std.pillar)!.weight,
    licence:
      seed.for === "licence_renewal" && a.licence.validTo
        ? { number: a.licence.number, validTo: a.licence.validTo }
        : undefined,
    entered: entered(caller, seed),
    checks: checks(seed),
    decisions: decisionsFor(caller, base.status),
    decision:
      decided && base.decidedAt && base.decidedBy
        ? { status: base.status, at: base.decidedAt, by: base.decidedBy, reason: demo?.reason }
        : undefined,
    previous: at > 0 ? neighbour(waiting[at - 1]) : null,
    next: at >= 0 ? neighbour(waiting[at + 1]) : null,
    can: {
      open:
        caller.official.can.reviewEvidence &&
        seed.file !== null &&
        base.status !== "returned_unread",
      returnUnread: decisionsFor(caller, base.status).length > 0 && seed.file !== null,
    },
  };
}

/** The caller's own openings today: the sample world's, then the demo's, newest first. */
function openings(caller: Caller, state: FixtureState): EvidenceOpening[] {
  const { world } = caller;
  const view = inView(caller);
  const line = (id: string, itemId: string, at: string, note: string, live: boolean) => {
    const seed = view.find((s) => s.id === itemId);
    if (!seed) return [];
    const a = world.academy(seed.academy);
    const returned = evidenceStatus(state, seed) === "returned_unread";
    return [
      {
        id,
        itemId,
        at,
        academy: { id: a.id, name: a.name },
        document: text(`document.${seed.document}`),
        note: returned
          ? text("note.returned_unread")
          : text(
              `note.${note}`,
              note === "signed_link" ? { minutes: LINK_SECONDS / 60 } : undefined,
            ),
        live: live && !returned,
      },
    ];
  };
  return [
    ...OPENING_SEEDS.filter((o) => world.official(o.by).id === caller.official.id).flatMap((o) =>
      line(o.id, o.item, world.at(o.at), o.note, Boolean(o.live)),
    ),
    ...state.evidenceOpenings
      .filter((o) => o.by === caller.official.id && o.at.slice(0, 10) === LOCAL_TODAY)
      .flatMap((o) => line(o.id, o.itemId, o.at, "signed_link", true)),
  ].sort((x, y) => y.at.localeCompare(x.at));
}

function list(caller: Caller, state: FixtureState, query: EvidenceQuery): EvidenceList {
  const { world } = caller;
  const { tab = "waiting", q, scope, pillar, source, reviewer, cursor, limit = 25 } = query;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
      { field: "limit", message: "1 to 100" },
    ]);
  const leaves = caller.official.leaves;
  // An office outside reach is `not_found`, like an id that does not exist.
  const scoped = scope === undefined ? null : world.leavesOf(scope);
  if (scoped && (!scoped.length || !scoped.every((l) => leaves.includes(l)))) throw notFound();
  if (scope !== undefined && !scoped) throw notFound();
  const words = q?.trim().toLowerCase();
  const tabOf = (s: EvidenceStatus) =>
    s === "waiting" ? "waiting" : s === "escalated" ? "escalated" : "decided";
  const all = inView(caller);
  // What the filters other than the tab leave: the list is a tab of these, and so are the tab
  // counts.
  const narrowed = Boolean(words || scoped || pillar || source || reviewer);
  const kept = all
    .filter((s) => !scoped || scoped.includes(evidenceLeaf(s)))
    .filter((s) => !pillar || standardOf(s.standard).pillar === pillar)
    .filter((s) => !source || sourceOf(s) === source)
    .filter((s) => {
      if (!reviewer) return true;
      if (reviewer === "unassigned") return s.reviewer === null;
      return s.reviewer !== null && world.official(s.reviewer).id === reviewer;
    })
    .filter((s) => {
      if (!words) return true;
      const a = world.academy(s.academy);
      return (
        Object.values(a.name).some((n) => n.toLowerCase().includes(words)) ||
        s.standard.includes(words)
      );
    });
  const countOf = (t: "waiting" | "escalated" | "decided") =>
    kept.filter((s) => tabOf(evidenceStatus(state, s)) === t).length;
  const rows = kept
    .filter((s) => tabOf(evidenceStatus(state, s)) === tab)
    .sort(queueOrder)
    .map((s) => row(caller, state, s));
  if (tab === "decided") rows.sort((x, y) => (y.decidedAt ?? "").localeCompare(x.decidedAt ?? ""));
  const start = decodeCursor(cursor, rows.length);

  const offices = wholeOfficesIn(leaves);
  // Decisions made in the demo this week join the sample week's figures.
  const made = all.filter((s) => {
    const d = demoDecision(state, s.id);
    return d && d.status !== "escalated";
  });
  const decided = offices.reduce((n, o) => n + WEEK_DECIDED[o], 0) + made.length;
  const onTime =
    offices.reduce((n, o) => n + WEEK_ON_TIME[o], 0) +
    made.filter((s) => !overTarget(s, LOCAL_NOW)).length;
  const oldest = all
    .filter((s) => evidenceStatus(state, s) === "waiting")
    .sort(queueOrder)
    .find(() => decisionsFor(caller, "waiting").length > 0);
  return {
    items: rows.slice(start, start + limit),
    nextCursor: start + limit < rows.length ? encodeCursor(start + limit) : undefined,
    total: rows.length,
    counts: {
      // Unnarrowed, the queue counts the items of academies the sample cannot name.
      waiting: narrowed ? countOf("waiting") : evidenceWaiting(state, leaves),
      escalated: countOf("escalated"),
      decided: countOf("decided"),
    },
    summary: {
      waiting: evidenceWaiting(state, leaves),
      overTarget: evidenceOverTarget(state, leaves, LOCAL_NOW),
      targetDays: TARGET_DAYS,
      escalated: all.filter((s) => evidenceStatus(state, s) === "escalated").length,
    },
    week: {
      decided,
      reviewers: caller.official.all ? WEEK_REVIEWERS : null,
      onTimePct: decided ? Math.round((onTime / decided) * 100) : 0,
    },
    openingsToday: openings(caller, state),
    reviewers: world.officials
      .filter((o) => o.can.reviewEvidence && o.leaves.some((l) => leaves.includes(l)))
      .map((o) => world.officialRef(o.key)),
    oldestId: oldest?.id ?? null,
  };
}

function page(caller: Caller, seed: EvidenceSeed): EvidenceDocumentView["page"] {
  const { world } = caller;
  const a = world.academy(seed.academy);
  if (seed.id === "ev_06")
    return {
      title: text("page.certificate_of_insurance"),
      issuer: world.def.standards.insurer,
      fields: [
        { key: "insured", value: { kind: "name", name: a.name } },
        { key: "policy", value: { kind: "masked", last4: "4471" } },
        { key: "cover", value: { kind: "period", from: "2026-12-01", to: "2027-11-30" } },
        {
          key: "activities",
          value: { kind: "text", text: text("activities.athletics_trail", { from: 6, to: 17 }) },
        },
        {
          key: "public_liability",
          value: { kind: "money", minor: 500_000_000, currency: world.profile.fineCurrency },
        },
      ],
      note: text("page.insurance_note"),
    };
  return {
    title: text(`document.${seed.document}`),
    fields: [
      { key: "holder", value: { kind: "name", name: a.name } },
      { key: "dated", value: { kind: "date", date: seed.sentAt.slice(0, 10) } },
    ],
    note: text("page.sample_note"),
  };
}

export function evidenceFixture(rt: FixtureRuntime): EvidenceApi {
  /** The reviewer and the item they may decide on, or the right refusal. */
  const reviewing = (itemId: string) => {
    const caller = rt.caller("evidence");
    if (!caller.official.can.reviewEvidence)
      throw new ApiError("permission_denied", "Reviews need the reviewer role.");
    const seed = find(caller, itemId);
    return { caller, seed, status: evidenceStatus(rt.state, seed) };
  };
  const record = (
    seed: EvidenceSeed,
    decision: { status: Exclude<EvidenceStatus, "waiting">; reason?: string; note?: string },
    caller: Caller,
  ) => {
    rt.state.evidenceDecisions = {
      ...rt.state.evidenceDecisions,
      [seed.id]: [
        ...(rt.state.evidenceDecisions[seed.id] ?? []),
        { ...decision, by: caller.official.id, at: caller.world.at(LOCAL_NOW) },
      ],
    };
    bumpRevision(rt.state, `evidence:${seed.id}`);
  };
  const decided = () =>
    new ApiError("failed_precondition", "A decision is already on record.", [], "already_decided");

  return {
    getEvidenceAccess: () =>
      rt.read("getEvidenceAccess", () => {
        const { world, official: me } = rt.caller();
        return {
          canReview: me.can.reviewEvidence && me.can.sections.includes("evidence"),
          reviewers: world.officials
            .filter((o) => o.can.reviewEvidence)
            .map((o) => world.officialRef(o.key)),
          grantedBy: world.officials
            .filter((o) => o.can.resolveEscalatedEvidence)
            .map((o) => world.officialRef(o.key)),
        };
      }),

    listEvidence: (query = {}) =>
      rt.read("listEvidence", () => list(rt.caller("evidence"), rt.state, query)),

    getEvidenceItem: ({ itemId }) =>
      rt.read("getEvidenceItem", () => {
        const caller = rt.caller("evidence");
        return item(caller, rt.state, find(caller, itemId));
      }),

    openEvidenceDocument: ({ itemId, idempotencyKey }) =>
      rt.write("openEvidenceDocument", idempotencyKey, (): EvidenceDocumentView => {
        const { caller, seed, status } = reviewing(itemId);
        if (!seed.file || status === "returned_unread")
          throw new ApiError(
            "failed_precondition",
            "There is no document to open.",
            [],
            "document_removed",
          );
        const at = caller.world.at(LOCAL_NOW);
        const opening = {
          id: `op_demo_${rt.state.evidenceOpenings.length + 1}`,
          itemId: seed.id,
          by: caller.official.id,
          at,
        };
        rt.state.evidenceOpenings = [...rt.state.evidenceOpenings, opening];
        const expires = new Date(Date.parse(`${LOCAL_NOW}Z`) + LINK_SECONDS * 1000)
          .toISOString()
          .slice(0, 19);
        return {
          openingId: opening.id,
          openedAt: at,
          expiresAt: caller.world.at(expires),
          lastsSeconds: LINK_SECONDS,
          download: false,
          file: seed.file,
          // The sample document behind the link: one the server made for this opening, readable by the opener only.
          fileId: storeSystemFile(
            rt,
            "evidence_document",
            seed.file.name,
            "application/pdf",
            pdfBytes(seed.file.name, [
              "Sample document of the demonstration.",
              "It stands in for the file the academy sent. No real record, no person, no child.",
              `Pages in the original: ${seed.file.pages}`,
            ]),
            [caller.official.id],
          ).id,
          page: page(caller, seed),
        };
      }),

    decideEvidence: ({ itemId, decision, reason, note, revision, idempotencyKey }) =>
      rt.write("decideEvidence", idempotencyKey, () => {
        const { caller, seed, status } = reviewing(itemId);
        checkRevision(rt.state, `evidence:${seed.id}`, revision);
        if (status !== "waiting" && status !== "escalated") throw decided();
        const allowed = decisionsFor(caller, status);
        if (!allowed.length)
          throw new ApiError("permission_denied", "An escalated item is decided by its resolver.");
        if (!allowed.includes(decision))
          throw new ApiError("invalid_argument", "This decision is not offered here.", [
            { field: "decision", message: "Choose a decision from the list." },
          ]);
        const why = typeof reason === "string" ? reason.trim() : "";
        refuseAPerson("reason", why);
        const aside = typeof note === "string" ? note.trim() : "";
        refuseAPerson("note", aside);
        const fields = [];
        if (
          (decision === "ask_again" || decision === "reject") &&
          (why.length < 10 || why.length > 500)
        )
          fields.push({ field: "reason", message: "Say why, in 10 to 500 characters." });
        if (aside.length > 500) fields.push({ field: "note", message: "Up to 500 characters." });
        if (fields.length) throw new ApiError("invalid_argument", "Check the decision.", fields);
        record(
          seed,
          {
            status: OUTCOME[decision],
            reason: decision === "ask_again" || decision === "reject" ? why : undefined,
            note: aside || undefined,
          },
          caller,
        );
        return item(caller, rt.state, seed);
      }),

    returnEvidenceUnread: ({ itemId, idempotencyKey }) =>
      rt.write("returnEvidenceUnread", idempotencyKey, () => {
        const { caller, seed, status } = reviewing(itemId);
        if (status !== "waiting" && status !== "escalated") throw decided();
        if (!decisionsFor(caller, status).length)
          throw new ApiError("permission_denied", "An escalated item is decided by its resolver.");
        record(seed, { status: "returned_unread" }, caller);
        return item(caller, rt.state, seed);
      }),
  };
}
