import type {
  AuditAccess,
  AuditActor,
  AuditApi,
  AuditEntry,
  AuditKind,
  AuditOptions,
  AuditPaper,
  AuditQuery,
  AuditWorkspace,
} from "../../contracts/audit";
import type { Page, TextRef } from "../../contracts/common";
import { ApiError, type ApiFieldError } from "../errors";
import { decodeCursor, encodeCursor } from "./paging";
import { refuseAPerson } from "./academy-notes";
import { adminOf, recordAudit, type StoredAuditLine } from "./admin-state";
import { BASE_ACADEMIES, LOCAL_NOW, LOCAL_TODAY, type AcademyKey, type OfficialKey } from "./base";
import { notFound } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World } from "./world";

/*
 * AUDIT domain on sample data (boards CcAudit and CcAuditor). The lines of 13 and 14 Nov are
 * the boards'; what an official does in the demo's access, audit and settings screens is added
 * on top (./admin-state.ts), so a flow leaves its trace. No line can be edited or deleted, a
 * masked value is stored masked, and the line about a safeguarding alert names no academy.
 */

const KINDS: readonly AuditKind[] = [
  "opening",
  "export",
  "request",
  "inspection",
  "sign_in",
  "system",
  "settings",
  "decision",
  "enforcement",
  "answer",
  "read",
  "refused",
  "granted",
];

/** The auditor's window (board CcAuditor). */
const ACCESS = {
  grantedOn: "2026-11-09",
  from: "2026-11-10",
  to: "2026-11-28",
  reads: 212,
} as const;

interface Seed {
  id: string;
  at: string;
  actor: OfficialKey | "outside" | "system" | { owner: AcademyKey };
  kind: AuditKind;
  what: TextRef;
  detail?: TextRef;
  academy?: AcademyKey | "all" | "hidden";
  /** A reference built from the authority's own prefixes. */
  reference?: (world: World) => string;
  changes?: AuditEntry["changes"];
  signedIn?: true;
}

const caseRef = (serial: string) => (w: World) => `${w.def.refs.case}-${serial}`;
const requestRef = (serial: string) => (w: World) => `${w.def.refs.request}-${serial}`;
const t = (key: string, params?: TextRef["params"]): TextRef =>
  params ? { key, params } : { key };

const SEEDS: readonly Seed[] = [
  {
    id: "AUD-2026-118214",
    at: "2026-11-14T16:40:00",
    actor: "licensing",
    kind: "opening",
    what: t("opened_shared_record"),
    detail: t("also_in_other_logs"),
    academy: "elite",
    reference: requestRef("2026-0113"),
  },
  {
    id: "AUD-2026-118213",
    at: "2026-11-14T16:31:00",
    actor: "auditor",
    kind: "read",
    what: t("opened_case"),
    academy: "karate",
    reference: caseRef("2026-027"),
  },
  {
    id: "AUD-2026-118212",
    at: "2026-11-14T16:20:00",
    actor: "auditor",
    kind: "export",
    what: t("exported_audit_log", { from: "2026-10-01", to: "2026-10-31" }),
    detail: t("masked_stay_masked"),
    academy: "all",
    reference: () => "EXP-2026-0220",
  },
  {
    id: "AUD-2026-118211",
    at: "2026-11-14T15:58:00",
    actor: "auditor",
    kind: "export",
    what: t("exported_audit_log", { from: "2026-11-01", to: "2026-11-13" }),
    detail: t("masked_reason_quarterly"),
    academy: "all",
    reference: () => "EXP-2026-0219",
  },
  {
    id: "AUD-2026-118210",
    at: "2026-11-14T15:52:00",
    actor: "licensing",
    kind: "request",
    what: t("asked_staff_credential"),
    detail: t("waiting_for_approver"),
    academy: "karate",
    reference: requestRef("2026-0115"),
  },
  {
    id: "AUD-2026-118209",
    at: "2026-11-14T15:51:00",
    actor: "auditor",
    kind: "refused",
    what: t("tried_safeguarding_by_academy"),
    detail: t("refused_not_in_access"),
    academy: "all",
  },
  {
    id: "AUD-2026-118208",
    at: "2026-11-14T15:40:00",
    actor: "auditor",
    kind: "read",
    what: t("opened_approval_chains"),
    academy: "all",
  },
  {
    id: "AUD-2026-118207",
    at: "2026-11-14T15:30:00",
    actor: "inspector_b",
    kind: "inspection",
    what: t("started_follow_up"),
    detail: t("findings_to_recheck", { count: 2 }),
    academy: "ace_tennis",
  },
  {
    id: "AUD-2026-118206",
    at: "2026-11-14T15:02:00",
    actor: "outside",
    kind: "sign_in",
    what: t("removed_only_passkey"),
    detail: t("no_sign_in_until_second_factor"),
    reference: () => "••• Q7",
  },
  {
    id: "AUD-2026-118205",
    at: "2026-11-14T13:40:00",
    actor: "system",
    kind: "system",
    what: t("safeguarding_triage_overdue", { count: 1 }),
    detail: t("academy_hidden"),
    academy: "hidden",
  },
  {
    id: "AUD-2026-118204",
    at: "2026-11-14T11:05:00",
    actor: "licensing",
    kind: "settings",
    what: t("changed_standard_draft", { version: 4 }),
    detail: t("standard_fields", { count: 3 }),
    academy: "all",
    reference: () => "people.safeguarding_training",
    signedIn: true,
    changes: [
      {
        field: t("training_renewal"),
        before: t("every_years", { count: 2 }),
        after: t("every_years", { count: 1 }),
      },
      { field: t("takes_effect"), before: null, after: t("on_date", { date: "2027-02-01" }) },
      { field: t("grace"), before: null, after: t("days", { count: 60 }) },
      { field: t("applies_to"), before: t("all_academies"), after: t("all_academies") },
    ],
  },
  {
    id: "AUD-2026-118203",
    at: "2026-11-14T09:41:00",
    actor: "licensing",
    kind: "decision",
    what: t("approved_credential"),
    detail: t("from_evidence_queue", { ending: "8L2D" }),
    academy: "gymnastics",
  },
  {
    id: "AUD-2026-118190",
    at: "2026-11-13T16:20:00",
    actor: "licensing",
    kind: "enforcement",
    what: t("sent_notice"),
    detail: t("academy_opened_at", { time: "16:48" }),
    academy: "ace_tennis",
    reference: caseRef("2026-044"),
  },
  {
    id: "AUD-2026-118188",
    at: "2026-11-13T15:05:00",
    actor: { owner: "elite" },
    kind: "answer",
    what: t("shared_record", { count: 1 }),
    detail: t("one_incident_report"),
    academy: "elite",
    reference: requestRef("2026-0113"),
  },
  {
    id: "AUD-2026-118102",
    at: "2026-11-09T10:30:00",
    actor: "chair",
    kind: "granted",
    what: t("granted_audit_access", { from: ACCESS.from, to: ACCESS.to }),
    detail: t("approved_by_second"),
    academy: "all",
  },
];

const OUTSIDE_ID = "ofc_outside";

function actorOf(world: World, actor: Seed["actor"]): AuditActor {
  if (actor === "system") return { kind: "system" };
  if (actor === "outside") {
    const { name, initials } = world.def.access.outside;
    return {
      kind: "official",
      official: { id: OUTSIDE_ID, name, initials, picture: world.pictureOf(name) },
      role: "technical_director",
    };
  }
  if (typeof actor === "object") {
    const owner = world.def.owners[actor.owner];
    return { kind: "academy", name: owner.name, academy: world.academyRef(actor.owner) };
  }
  return { kind: "official", official: world.officialRef(actor), role: world.official(actor).role };
}

const academyOf = (world: World, academy: Seed["academy"]): AuditEntry["academy"] =>
  academy === undefined
    ? null
    : academy === "all"
      ? { kind: "all" }
      : academy === "hidden"
        ? { kind: "hidden" }
        : { kind: "one", academy: world.academyRef(academy) };

function seedEntry(world: World, s: Seed): AuditEntry {
  return {
    id: s.id,
    at: world.at(s.at),
    actor: actorOf(world, s.actor),
    kind: s.kind,
    what: s.what,
    detail: s.detail,
    academy: academyOf(world, s.academy),
    reference: s.reference ? s.reference(world) : null,
    changes: s.changes,
    signedInWith: s.signedIn ? world.profile.signInMethods[0]?.key : undefined,
  };
}

function storedEntry(world: World, s: StoredAuditLine): AuditEntry {
  return {
    id: s.id,
    at: world.at(s.at),
    actor: actorOf(world, s.actor),
    kind: s.kind,
    what: s.what,
    detail: s.detail,
    academy: academyOf(world, s.academy),
    reference: s.reference ?? null,
    changes: s.changes,
    officials: s.officials?.map((key) => world.officialRef(key)),
  };
}

/** Every line the caller may read, newest first: a line about an academy outside reach is left out. */
function linesOf({ world, official }: Caller, rt: FixtureRuntime): AuditEntry[] {
  const inReach = (academy: AcademyKey | "all" | "hidden" | undefined) =>
    academy === undefined ||
    academy === "all" ||
    academy === "hidden" ||
    official.leaves.includes(BASE_ACADEMIES[academy].leaf);
  const seeds = SEEDS.filter((s) => inReach(s.academy)).map((s) => seedEntry(world, s));
  const stored = adminOf(rt)
    .auditLog.filter((s) => inReach(s.academy))
    .map((s) => storedEntry(world, s));
  return [...stored, ...seeds].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** The words a search may match: who, the academy, the reference and the line's own keys. */
function haystack(e: AuditEntry): string {
  const who =
    e.actor.kind === "official"
      ? Object.values(e.actor.official.name)
      : e.actor.kind === "academy"
        ? Object.values(e.actor.name)
        : [];
  const where = e.academy?.kind === "one" ? Object.values(e.academy.academy.name) : [];
  const about = (e.officials ?? []).flatMap((o) => Object.values(o.name));
  return [...who, ...about, ...where, e.reference ?? "", e.id, e.what.key.replaceAll("_", " ")]
    .join(" ")
    .toLowerCase();
}

function accessOf(world: World, rt: FixtureRuntime): AuditAccess {
  const changed = adminOf(rt).auditAccess;
  return {
    auditor: world.officialRef("auditor"),
    grantedBy: world.officialRef("chair"),
    approvedBy: world.officialRef("licensing"),
    grantedOn: ACCESS.grantedOn,
    from: ACCESS.from,
    to: changed?.until ?? ACCESS.to,
    reads: ACCESS.reads,
    ended: changed?.ended === true,
  };
}

/** Whole days from one day to another, both counted. */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

function workspace({ world }: Caller, rt: FixtureRuntime): AuditWorkspace {
  const admin = adminOf(rt);
  const access = accessOf(world, rt);
  const sample: readonly {
    serial: string;
    academy: AcademyKey;
    step: string;
    result: AuditWorkspace["sample"]["rows"][number]["result"];
  }[] = [
    { serial: "2026-027", academy: "karate", step: "measure_two_people", result: "matches" },
    { serial: "2026-031", academy: "falcons", step: "warning_corrective", result: "matches" },
    { serial: "2026-042", academy: "volleyball", step: "late_report_notice", result: "question" },
    { serial: "2026-015", academy: "trail", step: "renewal_reminder", result: "unchecked" },
  ];
  const seeded: AuditPaper[] = [
    {
      id: "paper_1",
      title: t("notice_sent_late", { caseId: `${world.def.refs.case}-2026-042`, days: 2 }),
      at: world.at("2026-11-14T15:12:00"),
      result: "question",
      shared: admin.auditPapersShared,
    },
    {
      id: "paper_2",
      title: t("pack_publish_two_approvers", { version: 3 }),
      at: world.at("2026-11-12T11:03:00"),
      result: "done",
      shared: admin.auditPapersShared,
    },
  ];
  const typed: AuditPaper[] = admin.auditNotes.map((n) => ({
    id: n.id,
    title: { text: n.text },
    at: world.at(n.at),
    result: n.result,
    shared: admin.auditPapersShared,
  }));
  return {
    access: {
      grantedBy: access.grantedBy,
      approvedBy: access.approvedBy,
      grantedOn: access.grantedOn,
      why: t("annual_audit", { year: 2026 }),
      from: access.from,
      to: access.to,
      day: daysBetween(access.from, LOCAL_TODAY),
      days: daysBetween(access.from, access.to),
    },
    canRead: ["cases", "standards", "inspections", "approvals", "audit_log", "reports"],
    notInAccess: ["safeguarding_by_academy", "record_requests", "sign_in_settings"],
    readsToday: [
      {
        at: world.at("2026-11-14T16:31:00"),
        what: t("opened_case_ref", { caseId: `${world.def.refs.case}-2026-027` }),
        detail: t("timeline_and_appeal"),
      },
      {
        at: world.at("2026-11-14T16:20:00"),
        what: t("exported_audit_log", { from: "2026-10-01", to: "2026-10-31" }),
        detail: t("masked_stay_masked"),
      },
      { at: world.at("2026-11-14T15:58:00"), what: t("opened_pack", { version: 3 }) },
      { at: world.at("2026-11-14T15:40:00"), what: t("opened_approval_chains") },
    ],
    sample: {
      size: 25,
      checked: 18,
      rows: sample.map((r) => ({
        caseId: `${world.def.refs.case}-${r.serial}`,
        academy: world.academyRef(r.academy),
        step: t(r.step),
        result: r.result,
      })),
    },
    papers: [...typed.reverse(), ...seeded],
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);

export function auditFixture(rt: FixtureRuntime): AuditApi {
  /** Whoever may read the log. The auditor loses it once the access was ended. */
  const reader = (): Caller => {
    const caller = rt.caller("settings");
    const { official, world } = caller;
    if (!official.can.viewAudit)
      throw new ApiError("permission_denied", "Your role cannot read the audit log.");
    if (official.role === "auditor" && accessOf(world, rt).ended)
      throw new ApiError("permission_denied", "This audit access has ended.");
    return caller;
  };
  const auditor = (): Caller => {
    const caller = rt.caller("audit");
    if (accessOf(caller.world, rt).ended)
      throw new ApiError("permission_denied", "This audit access has ended.");
    return caller;
  };

  return {
    listAuditEntries: (query: AuditQuery = {}) =>
      rt.read("listAuditEntries", (): Page<AuditEntry> => {
        const caller = reader();
        const { world } = caller;
        if (
          query.officialId &&
          !world.officials.some((o) => o.id === query.officialId) &&
          query.officialId !== OUTSIDE_ID
        )
          throw notFound();
        if (
          query.academyId &&
          !world.academies.some(
            (a) => a.id === query.academyId && caller.official.leaves.includes(a.leaf),
          )
        )
          throw notFound();
        const q = query.q?.trim().toLowerCase();
        const rows = linesOf(caller, rt).filter(
          (e) =>
            (!query.kind || e.kind === query.kind) &&
            (!query.officialId ||
              (e.actor.kind === "official" && e.actor.official.id === query.officialId)) &&
            (!query.academyId ||
              (e.academy?.kind === "one" && e.academy.academy.id === query.academyId)) &&
            (!query.from || e.at.slice(0, 10) >= query.from) &&
            (!query.to || e.at.slice(0, 10) <= query.to) &&
            (!q || haystack(e).includes(q)),
        );
        const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
        const start = decodeCursor(query.cursor, rows.length);
        const items = rows.slice(start, start + limit);
        return {
          items,
          total: rows.length,
          ...(start + limit < rows.length ? { nextCursor: encodeCursor(start + limit) } : {}),
        };
      }),

    getAuditOptions: () =>
      rt.read("getAuditOptions", (): AuditOptions => {
        const caller = reader();
        const { world, official } = caller;
        const lines = linesOf(caller, rt);
        const named = new Map<string, AuditEntry["academy"] & { kind: "one" }>();
        for (const e of lines)
          if (e.academy?.kind === "one") named.set(e.academy.academy.id, e.academy);
        const mayManage = official.key === "chair" || official.key === "licensing";
        const days = lines.map((e) => e.at.slice(0, 10)).sort();
        return {
          officials: world.officials.map((o) => ({
            official: world.officialRef(o.key),
            role: o.role,
          })),
          academies: [...named.values()].map((a) => a.academy),
          kinds: KINDS,
          range: { from: days[0] ?? LOCAL_TODAY, to: days[days.length - 1] ?? LOCAL_TODAY },
          access: mayManage ? accessOf(world, rt) : null,
          can: { export: true, manageAccess: mayManage },
        };
      }),

    recordAuditExport: ({ idempotencyKey, ...input }) =>
      rt.write("recordAuditExport", idempotencyKey, () => {
        const caller = reader();
        const details: ApiFieldError[] = [];
        if (!DAY.test(input.from ?? "")) details.push({ field: "from", message: "Choose a day." });
        if (!DAY.test(input.to ?? "") || input.to < input.from)
          details.push({ field: "to", message: "Choose a day on or after the start." });
        const reason = String(input.reason ?? "").trim();
        refuseAPerson("reason", reason);
        if (reason.length < 3) details.push({ field: "reason", message: "Say why." });
        if (details.length) throw invalid(details);
        const exports = adminOf(rt).auditLog.filter((l) => l.kind === "export").length;
        const line = recordAudit(rt, caller, LOCAL_NOW, {
          kind: "export",
          what: t("exported_audit_log", { from: input.from, to: input.to }),
          detail: t("masked_stay_masked"),
          academy: "all",
          reference: `EXP-2026-${String(221 + exports).padStart(4, "0")}`,
        });
        return storedEntry(caller.world, line);
      }),

    setAuditAccessEnd: ({ until, idempotencyKey }) =>
      rt.write("setAuditAccessEnd", idempotencyKey, () => {
        const caller = reader();
        const { world, official } = caller;
        if (official.key !== "chair" && official.key !== "licensing")
          throw new ApiError("permission_denied", "Only who granted this access can change it.");
        const admin = adminOf(rt);
        if (accessOf(world, rt).ended)
          throw new ApiError("failed_precondition", "This access has ended.", [], "already_ended");
        if (until === undefined) {
          admin.auditAccess = { until: LOCAL_TODAY, ended: true };
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "granted",
            what: t("audit_access_ended"),
            academy: "all",
          });
        } else {
          if (!DAY.test(until) || until < LOCAL_TODAY)
            throw invalid([{ field: "until", message: "Choose a day from today on." }]);
          admin.auditAccess = { until, ended: false };
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "granted",
            what: t("audit_access_end_changed", { until }),
            academy: "all",
          });
        }
        return accessOf(world, rt);
      }),

    getAuditWorkspace: () => rt.read("getAuditWorkspace", () => workspace(auditor(), rt)),

    addAuditNote: ({ text, result, idempotencyKey }) =>
      rt.write("addAuditNote", idempotencyKey, () => {
        const caller = auditor();
        const admin = adminOf(rt);
        const note = String(text ?? "").trim();
        refuseAPerson("text", note);
        if (note.length < 3 || note.length > 500)
          throw invalid([{ field: "text", message: "Write between 3 and 500 characters." }]);
        const stored = {
          id: `paper_demo_${admin.auditNotes.length + 1}`,
          text: note,
          result: result === "done" ? ("done" as const) : ("question" as const),
          at: LOCAL_NOW,
        };
        admin.auditNotes.push(stored);
        return {
          id: stored.id,
          title: { text: stored.text },
          at: caller.world.at(stored.at),
          result: stored.result,
          shared: admin.auditPapersShared,
        };
      }),

    shareAuditPapers: ({ idempotencyKey }) =>
      rt.write("shareAuditPapers", idempotencyKey, () => {
        const caller = auditor();
        adminOf(rt).auditPapersShared = true;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "read",
          what: t("shared_working_papers"),
          academy: "all",
        });
        return workspace(caller, rt);
      }),
  };
}
