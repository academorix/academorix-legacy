import type {
  ApplicantContactRole,
  Application,
  ApplicationEvent,
  ApplicationRow,
  ApplicationsApi,
  ApplicationStatus,
  RegistrationOptions,
} from "../../contracts/applications";
import { APPLICANT_CONTACT_ROLES } from "../../contracts/applications";
import type { ReportsThrough, SportKey } from "../../contracts/common";
import { ApiError, type ApiFieldError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import {
  ADD_NAME_LENGTH,
  ADD_ROUTES,
  ADD_SPORTS,
  addedIdOf,
  addedLive,
  addedNumberOf,
  leafOfArea,
  nextAddedSerial,
  type StoredAddedAcademy,
} from "./academies-added";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY, LEAF_OFFICE } from "./base";
import { opsOf, type StoredApplication } from "./ops-state";
import { decodeCursor, encodeCursor } from "./paging";
import { addDays, notFound } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * APPLICATIONS on sample data. An application and the register's applicant are one thing kept in
 * two places: the register's `StoredAddedAcademy` (the academy as the register lists it, licence
 * pending) and the `StoredApplication` (the intake's own record, timeline and status), with the
 * same serial. Approving licenses the register entry; declining takes it off the list. The status
 * moves with the clock: an application is `in_review` twenty seconds after it was received, and
 * an information request is answered sixty seconds after it was sent.
 */

const REVIEW_AFTER_MS = 20_000;
const REPLY_AFTER_MS = 60_000;
const TEXT_MIN = 20;
const TEXT_MAX = 500;

const iso = (ms: number) => new Date(ms).toISOString();
const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

const referenceOf = (caller: Caller, a: StoredApplication) =>
  `${caller.world.def.applicationPrefix}-${a.serial}`;

/** The status, the whole timeline and the open request, as they are at `now`. */
function standing(a: StoredApplication, now: number) {
  const decided = a.timeline.find((e) => e.kind === "approved" || e.kind === "declined");
  const decidedAt = decided?.at;
  const events: (StoredApplication["timeline"][number] & { derived?: true })[] = [...a.timeline];
  const reviewAt = a.receivedAt + REVIEW_AFTER_MS;
  if (now >= reviewAt && (decidedAt === undefined || decidedAt > reviewAt))
    events.push({ at: reviewAt, kind: "review_started", by: null, derived: true });
  const asks = a.timeline.filter((e) => e.kind === "information_requested");
  let open: (typeof asks)[number] | undefined;
  for (const ask of asks) {
    const replyAt = ask.at + REPLY_AFTER_MS;
    if (now >= replyAt && (decidedAt === undefined || decidedAt > replyAt))
      events.push({ at: replyAt, kind: "information_received", by: null, derived: true });
    else if (decidedAt === undefined) open = ask;
  }
  events.sort((x, y) => x.at - y.at);
  const status: ApplicationStatus = decided
    ? decided.kind === "approved"
      ? "approved"
      : "declined"
    : open
      ? "needs_information"
      : now >= reviewAt
        ? "in_review"
        : "received";
  return { status, events, open, decidedAt };
}

const academyOf = (rt: FixtureRuntime, a: StoredApplication) =>
  addedLive(rt.state).find((x) => x.serial === a.serial) ??
  rt.state.addedAcademies.find((x) => x.serial === a.serial);

function rowOf(rt: FixtureRuntime, caller: Caller, a: StoredApplication): ApplicationRow {
  const now = rt.now();
  const s = standing(a, now);
  const leaf = leafOfArea(caller.world, a.areaId)!;
  return {
    id: referenceOf(caller, a),
    reference: referenceOf(caller, a),
    academyName: a.academyName,
    areaId: a.areaId,
    officeId: caller.world.officeOf[LEAF_OFFICE[leaf]].id,
    sports: a.sports as SportKey[],
    status: s.status,
    receivedAt: iso(a.receivedAt),
    ...(s.decidedAt !== undefined ? { decidedAt: iso(s.decidedAt) } : {}),
  };
}

function viewOf(rt: FixtureRuntime, caller: Caller, a: StoredApplication): Application {
  const { world, official } = caller;
  const now = rt.now();
  const s = standing(a, now);
  const row = rowOf(rt, caller, a);
  const academy = academyOf(rt, a);
  const timeline: ApplicationEvent[] = s.events.map((e) => ({
    at: iso(e.at),
    kind: e.kind,
    by: e.by ? world.officialRef(e.by) : null,
    ...(e.note ? { note: e.note } : {}),
  }));
  const open = s.status !== "approved" && s.status !== "declined";
  return {
    ...row,
    revision: revisionOf(rt.state, `application:${a.serial}`),
    contactRole: a.contactRole as ApplicantContactRole,
    reportsThrough: academy?.reportsThrough ?? "portal",
    timeline,
    ...(a.licenceNumber ? { licenceNumber: a.licenceNumber } : {}),
    ...(a.licenceNumber && academy
      ? { academy: { id: addedIdOf(academy), name: { en: academy.name } } }
      : {}),
    ...(s.open?.note ? { asked: { message: s.open.note, at: iso(s.open.at) } } : {}),
    can: {
      decide: open && official.can.planLicences,
      requestInformation: open && s.status !== "needs_information" && official.can.planLicences,
    },
  };
}

/**
 * Registers an applicant: the register's entry (licence pending, under an application number) and
 * the application with its timeline. Used by `startRegistration` and by the deprecated
 * `addAcademy`. Validation is the caller's.
 */
export function registerApplicant(
  rt: FixtureRuntime,
  caller: Caller,
  input: {
    name: string;
    areaId: string;
    sports: readonly SportKey[];
    reportsThrough: ReportsThrough;
    contactRole: ApplicantContactRole;
  },
  auditKey: "started_registration" | "academy_added",
): { stored: StoredAddedAcademy; number: string } {
  const { world, official } = caller;
  const stored: StoredAddedAcademy = {
    serial: nextAddedSerial(rt.state),
    name: input.name,
    areaId: input.areaId,
    sports: input.sports,
    reportsThrough: input.reportsThrough,
    on: LOCAL_TODAY,
    by: official.key,
  };
  rt.state.addedAcademies = [...(rt.state.addedAcademies ?? []), stored];
  const app: StoredApplication = {
    serial: stored.serial,
    academyName: input.name,
    sports: [...input.sports],
    areaId: input.areaId,
    contactRole: input.contactRole,
    status: "received",
    receivedAt: rt.now(),
    by: official.key,
    timeline: [{ at: rt.now(), kind: "received", by: null }],
    licenceNumber: null,
    academyId: addedIdOf(stored),
  };
  opsOf(rt).applications.push(app);
  const number = addedNumberOf(world, stored);
  recordAudit(rt, caller, LOCAL_NOW, {
    kind: "decision",
    what: { key: auditKey },
    reference: number,
  });
  return { stored, number };
}

function reader(rt: FixtureRuntime): Caller {
  return rt.caller("academies");
}

function planner(rt: FixtureRuntime): Caller {
  const caller = reader(rt);
  if (!caller.official.can.planLicences)
    throw new ApiError("permission_denied", "Your role cannot handle registrations.");
  return caller;
}

function find(rt: FixtureRuntime, caller: Caller, id: string): StoredApplication {
  const a = opsOf(rt).applications.find((x) => referenceOf(caller, x) === id);
  const leaf = a ? leafOfArea(caller.world, a.areaId) : undefined;
  if (!a || !leaf || !caller.official.leaves.includes(leaf)) throw notFound();
  return a;
}

export function applicationsFixture(rt: FixtureRuntime): ApplicationsApi {
  return {
    getRegistrationOptions: () =>
      rt.read("getRegistrationOptions", (): RegistrationOptions => {
        const { world, official } = planner(rt);
        return {
          areas: official.leaves.map((l) => ({
            areaId: world.areaOf[l].id,
            officeId: world.officeOf[LEAF_OFFICE[l]].id,
          })),
          sports: ADD_SPORTS,
          routes: ADD_ROUTES,
          nameLength: ADD_NAME_LENGTH,
        };
      }),

    startRegistration: ({ idempotencyKey: _key, ...input }) =>
      rt.write("startRegistration", _key, () => {
        const caller = planner(rt);
        const { world, official } = caller;
        const name = (input.academyName ?? "").replace(/\s+/g, " ").trim();
        const leaf = leafOfArea(world, input.areaId);
        const problems: ApiFieldError[] = [];
        if (name.length < ADD_NAME_LENGTH.min || name.length > ADD_NAME_LENGTH.max)
          problems.push({ field: "academyName", message: "Write 3 to 80 characters." });
        if (!leaf || !official.leaves.includes(leaf))
          problems.push({ field: "areaId", message: "Choose an area." });
        const sports = [...new Set(input.sports ?? [])];
        if (!sports.length || sports.some((s) => !ADD_SPORTS.includes(s)))
          problems.push({ field: "sports", message: "Choose at least one sport." });
        if (!APPLICANT_CONTACT_ROLES.includes(input.contactRole))
          problems.push({ field: "contactRole", message: "Choose who the contact is." });
        // Absent keeps the way every registration was made before the field: the portal.
        const through = input.reportsThrough ?? "portal";
        if (!ADD_ROUTES.includes(through))
          problems.push({ field: "reportsThrough", message: "Choose how it reports." });
        if (problems.length) throw invalid(problems);
        refuseAPerson("academyName", name);
        const same = name.toLowerCase();
        const taken =
          world.academies.some((a) => a.name.en.toLowerCase() === same) ||
          addedLive(rt.state).some((a) => a.name.toLowerCase() === same);
        if (taken)
          throw refused("The register already has an academy of this name.", "academy_exists");
        const { stored } = registerApplicant(
          rt,
          caller,
          {
            name,
            areaId: input.areaId,
            sports,
            reportsThrough: through,
            contactRole: input.contactRole,
          },
          "started_registration",
        );
        const app = opsOf(rt).applications.find((a) => a.serial === stored.serial)!;
        return viewOf(rt, caller, app);
      }),

    listApplications: ({ cursor, limit = 25, status, q } = {}) =>
      rt.read("listApplications", () => {
        const caller = reader(rt);
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const needle = q?.trim().toLowerCase();
        const rows = opsOf(rt)
          .applications.filter((a) => {
            const leaf = leafOfArea(caller.world, a.areaId);
            return leaf !== undefined && caller.official.leaves.includes(leaf);
          })
          .map((a) => rowOf(rt, caller, a))
          .filter(
            (r) =>
              (!status || r.status === status) &&
              (!needle ||
                r.academyName.toLowerCase().includes(needle) ||
                r.reference.toLowerCase().includes(needle)),
          )
          .reverse();
        const start = decodeCursor(cursor, rows.length);
        return {
          items: rows.slice(start, start + limit),
          nextCursor: start + limit < rows.length ? encodeCursor(start + limit) : undefined,
          total: rows.length,
        };
      }),

    getApplication: ({ applicationId }) =>
      rt.read("getApplication", () => {
        const caller = reader(rt);
        return viewOf(rt, caller, find(rt, caller, applicationId));
      }),

    decideApplication: ({ applicationId, decision, reason, revision, idempotencyKey }) =>
      rt.write("decideApplication", idempotencyKey, () => {
        const caller = planner(rt);
        const { world } = caller;
        const a = find(rt, caller, applicationId);
        checkRevision(rt.state, `application:${a.serial}`, revision);
        if (decision !== "approve" && decision !== "decline")
          throw invalid([{ field: "decision", message: "Approve it or decline it." }]);
        const text = (reason ?? "").trim();
        if (text.length < TEXT_MIN || text.length > TEXT_MAX)
          throw invalid([{ field: "reason", message: "Write 20 to 500 characters." }]);
        refuseAPerson("reason", text);
        const now = rt.now();
        const s = standing(a, now);
        if (s.status === "approved" || s.status === "declined")
          throw refused("This application was decided.", "already_decided");
        if (decision === "approve" && s.status === "needs_information")
          throw refused(
            "The academy has been asked for more information.",
            "waiting_for_information",
          );
        const academy = academyOf(rt, a)!;
        if (decision === "approve") {
          const leaf = leafOfArea(world, a.areaId)!;
          const licenceNumber = `${world.def.licencePrefix}-${world.def.licenceCodes[leaf]}-${a.serial}`;
          academy.approved = {
            on: LOCAL_TODAY,
            licenceNumber,
            validTo: addDays(LOCAL_TODAY, 364),
          };
          a.licenceNumber = licenceNumber;
        } else academy.declinedOn = LOCAL_TODAY;
        a.timeline.push({
          at: now,
          kind: decision === "approve" ? "approved" : "declined",
          by: caller.official.key,
          note: text,
        });
        bumpRevision(rt.state, `application:${a.serial}`);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "decision",
          what: { key: decision === "approve" ? "approved_application" : "declined_application" },
          reference: referenceOf(caller, a),
        });
        return viewOf(rt, caller, a);
      }),

    requestMoreInformation: ({ applicationId, message, revision, idempotencyKey }) =>
      rt.write("requestMoreInformation", idempotencyKey, () => {
        const caller = planner(rt);
        const a = find(rt, caller, applicationId);
        checkRevision(rt.state, `application:${a.serial}`, revision);
        const text = (message ?? "").trim();
        if (text.length < TEXT_MIN || text.length > TEXT_MAX)
          throw invalid([{ field: "message", message: "Write 20 to 500 characters." }]);
        refuseAPerson("message", text);
        const now = rt.now();
        const s = standing(a, now);
        if (s.status === "approved" || s.status === "declined")
          throw refused("This application was decided.", "already_decided");
        if (s.status === "needs_information")
          throw refused("The academy has been asked already.", "waiting_for_information");
        a.timeline.push({
          at: now,
          kind: "information_requested",
          by: caller.official.key,
          note: text,
        });
        bumpRevision(rt.state, `application:${a.serial}`);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "decision",
          what: { key: "asked_application_information" },
          reference: referenceOf(caller, a),
        });
        return viewOf(rt, caller, a);
      }),
  };
}
