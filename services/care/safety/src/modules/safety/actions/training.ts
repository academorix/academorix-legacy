import {
  CREDENTIAL_LABELS,
  TRAINING_CREDENTIAL_KINDS,
  checkTrainingEntry,
  checkTrainingTarget,
  credentialStatus,
  isCurrentCredential,
  latestCredentials,
  trainingProgress,
  type CredentialKind,
  type CredentialStatus,
  type StaffCredential,
  type TrainingProgress,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { config, files } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  rememberTenant,
  today,
  type Caller,
  type Em,
} from "../../read_model/services/core.service";
import {
  CredentialRow,
  StaffRow,
  TrainingRow,
  type Credential,
  type Staff,
  type Training,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { credentialsOf } from "../../read_model/functions/views.function";
import { staffReach } from "../../safety_admin/services/staff-reach.service";

/*
 * ACA-1507, training hours against a staff credential (server only: the staff app's Training hours
 * screen and the console's board wait for their board, design first). Behind the capability flag
 * `safety.trainingHours` (off everywhere): every endpoint refuses with `safety_training_hours_off`
 * before it reads or writes anything; a flag that cannot be read counts as off.
 *
 *   GET  /safety/my-training                             the caller's own current credentials with
 *                                                        hours this cycle (workforce.self, own staff record)
 *   GET  /safety/training-hours                          the current credentials and hours of every
 *                                                        staff member in the caller's safety.manage reach
 *   GET  /safety/credentials/:credentialId/training      one credential's entries (its holder, or
 *                                                        safety.manage reaching its holder; anyone else:
 *                                                        not_found)
 *   POST /safety/credentials/:credentialId/training      log minutes, a course title, the day, a
 *                                                        certificate file (its holder with workforce.self,
 *                                                        or safety.manage reaching its holder)
 *   PUT  /safety/credentials/:credentialId/training-target  minutes the credential needs (safety.manage
 *                                                        reaching its holder)
 *
 * Reach (ACA-3192 wave f7, the credential board's rule): safety.manage counts by node, never
 * "anywhere". A branch manager reaches staff on their branch's teams only, a root holder (owner,
 * admin) every staff member, and staff on no team are root holders' only (`staffReach`, shared with
 * GET /safety/credentials). A credential whose holder is outside the reach answers not_found, as
 * one in another academy does.
 *
 * Rules (@academorix/domain `safety/training-hours.ts`): whole minutes 1 to 6,000; a title of at most
 * 120 characters; a day from the credential's issue date to today; only the newest credential of its
 * kind for that person (a superseded one is closed). The holder is always resolved from the stored
 * credential and the caller's own staff record, never from the request. A certificate is a file the
 * caller uploaded as `staff_credential`, clean, attached to the entry (read by its uploader and
 * safety.manage); no certificate number is kept (the credential holds the last 4 of its reference only).
 * Audit: `credential.training_logged` (minutes, the day, ids) and `credential.training_target_set`;
 * never the course title or the file.
 */

export const TRAINING_FLAG = "safety.trainingHours";

export interface TrainingEntryWire {
  id: string;
  credentialId: string;
  minutes: number;
  title: string;
  doneOn: string;
  certificateFileId: string | null;
  loggedBy: string | null;
  createdAt: string;
}

export interface TrainingCredentialWire {
  credentialId: string;
  staffId: string;
  staffName: string;
  kind: string;
  label: string;
  issuer: string;
  /** The last 4 of the reference only. */
  referenceLast4: string | null;
  issuedOn: string;
  expiresOn: string;
  status: CredentialStatus;
  /** The newest credential of its kind for the person: hours count only toward this one. */
  current: boolean;
  progress: TrainingProgress;
}

export interface MyTrainingWire {
  credentials: TrainingCredentialWire[];
}

export interface TrainingBoardWire {
  rows: TrainingCredentialWire[];
  counts: { done: number; toGo: number; noTarget: number };
}

export interface CredentialTrainingWire {
  credential: TrainingCredentialWire;
  entries: TrainingEntryWire[];
  /** The caller may log hours against it (its holder, or safety.manage) and it is current. */
  canLog: boolean;
  canSetTarget: boolean;
}

const notFound = () =>
  coded.notFound("safety_training_credential_not_found", "credential not found");

/** `safety_training_hours_off` while the flag is off for the caller's academy (fails closed). */
async function requireTrainingOn(a: Caller): Promise<void> {
  const on = await config.capabilityFlag({ key: TRAINING_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on)
    throw coded.failedPrecondition(
      "safety_training_hours_off",
      "Training hours aren't switched on for this academy",
    );
}

const write = <T>(a: Caller, op: string, key: string | undefined, fn: (em: Em) => Promise<T>) =>
  idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, fn);
    },
  );

const read = async <T>(a: Caller, fn: (em: Em) => Promise<T>) => withTenant(await getOrm(), a, fn);

/** A stored kind as the domain's word (kinds are checked when a credential is saved). */
const domainKind = (k: string): CredentialKind =>
  TRAINING_CREDENTIAL_KINDS.find((x) => x === k) ?? "safeguarding_training";

const entryWire = (t: Training): TrainingEntryWire => ({
  id: t.id,
  credentialId: t.credentialId,
  minutes: t.minutes,
  title: t.title,
  doneOn: t.doneOn,
  certificateFileId: t.certificateFileId ?? null,
  loggedBy: t.loggedBy ?? null,
  createdAt: t.createdAt.toISOString(),
});

/** The domain's view of a stored credential. */
const domainCredential = (c: Credential): StaffCredential => ({
  id: c.id,
  staffId: c.staffId,
  kind: domainKind(c.kind),
  issuer: c.issuer,
  referenceLast4: c.referenceLast4 ?? null,
  issuedOn: c.issuedOn,
  expiresOn: c.expiresOn,
  verifiedBy: c.verifiedBy ?? null,
});

function credentialWire(
  c: Credential,
  staff: Staff | undefined,
  all: readonly StaffCredential[],
  entries: readonly Training[],
): TrainingCredentialWire {
  const d = domainCredential(c);
  return {
    credentialId: c.id,
    staffId: c.staffId,
    staffName: staff?.name ?? "",
    kind: d.kind,
    label: CREDENTIAL_LABELS[d.kind],
    issuer: c.issuer,
    referenceLast4: c.referenceLast4 ?? null,
    issuedOn: c.issuedOn,
    expiresOn: c.expiresOn,
    status: credentialStatus(d, today()),
    current: isCurrentCredential(all, d),
    progress: trainingProgress(
      entries.filter((e) => e.credentialId === c.id),
      d,
      c.trainingMinutesRequired ?? null,
    ),
  };
}

const KIND_ORDER = new Map(TRAINING_CREDENTIAL_KINDS.map((k, i) => [k, i]));
const byKind = (x: TrainingCredentialWire, y: TrainingCredentialWire) =>
  (KIND_ORDER.get(domainKind(x.kind)) ?? 9) - (KIND_ORDER.get(domainKind(y.kind)) ?? 9);

/** The current credentials (newest of each kind) of these staff records, with their hours. */
async function currentWires(em: Em, staff: readonly Staff[]): Promise<TrainingCredentialWire[]> {
  if (staff.length === 0) return [];
  const all = await credentialsOf(
    em,
    staff.map((s) => s.id),
  );
  const ids = staff.flatMap((s) => [...latestCredentials(all, s.id).values()].map((c) => c.id));
  if (ids.length === 0) return [];
  const rows = await em.find(CredentialRow, { id: { $in: ids } });
  const entries = await em.find(TrainingRow, { credentialId: { $in: ids } });
  const byId = new Map(staff.map((s) => [s.id, s]));
  return rows.map((c) => credentialWire(c, byId.get(c.staffId), all, entries));
}

/**
 * The credential and its holder, with whether the caller may see it: its holder (workforce.self),
 * or safety.manage reaching the holder by node (`staffReach`). Anyone else: not_found.
 */
async function credentialFor(
  em: Em,
  a: Caller,
  credentialId: string,
): Promise<{ c: Credential; staff: Staff; own: boolean; manage: boolean }> {
  if (!tryFromPublicId("credential", credentialId)) throw notFound();
  const c = await em.findOne(CredentialRow, { id: credentialId });
  if (!c) throw notFound();
  const staff = await em.findOne(StaffRow, { id: c.staffId });
  if (!staff) throw notFound();
  const own = staff.userId === a.userID && can(a, "workforce.self", null);
  const manage =
    can(a, "safety.manage", null) && (await staffReach(em, a, ["safety.manage"]))(staff);
  if (!own && !manage) throw notFound();
  return { c, staff, own, manage };
}

// --- reads -------------------------------------------------------------------------------------

export const myTraining = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/safety/my-training" },
  async (): Promise<MyTrainingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrainingOn(a);
      requirePermission(a, "workforce.self", null);
      return read(a, async (em) => {
        const mine = await em.find(StaffRow, { userId: a.userID });
        return { credentials: (await currentWires(em, mine)).sort(byKind) };
      });
    }),
);

export const trainingHoursBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/safety/training-hours" },
  async (): Promise<TrainingBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrainingOn(a);
      requirePermission(a, "safety.manage", null);
      return read(a, async (em) => {
        // ACA-3192 wave f7: only staff in the caller's safety.manage reach (by node).
        const inReach = await staffReach(em, a, ["safety.manage"]);
        const staff = (await em.find(StaffRow, {}, { orderBy: { name: "asc" } })).filter(inReach);
        const rows = (await currentWires(em, staff)).sort(
          (x, y) => x.staffName.localeCompare(y.staffName) || byKind(x, y),
        );
        return {
          rows,
          counts: {
            done: rows.filter((r) => r.progress.state === "done").length,
            toGo: rows.filter((r) => r.progress.state === "to_go").length,
            noTarget: rows.filter((r) => r.progress.state === "no_target").length,
          },
        };
      });
    }),
);

export const credentialTraining = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/safety/credentials/:credentialId/training",
  },
  async (req: { credentialId: string }): Promise<CredentialTrainingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrainingOn(a);
      return read(a, async (em) => {
        const { c, staff, manage } = await credentialFor(em, a, req.credentialId);
        const all = await credentialsOf(em, [staff.id]);
        const entries = await em.find(
          TrainingRow,
          { credentialId: c.id },
          { orderBy: [{ doneOn: "desc" }, { createdAt: "desc" }] },
        );
        const credential = credentialWire(c, staff, all, entries);
        return {
          credential,
          entries: entries.map(entryWire),
          canLog: credential.current,
          canSetTarget: manage,
        };
      });
    }),
);

// --- writes ------------------------------------------------------------------------------------

interface LogTrainingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  credentialId: string;
  /** Whole minutes, 1 to 6,000. */
  minutes: number;
  /** The course, at most 120 characters. */
  title: string;
  /** The day of the training (YYYY-MM-DD), from the credential's issue date to today. */
  doneOn: string;
  /** A certificate photo or PDF the caller uploaded as `staff_credential`. */
  certificateFileId?: string | null;
}

const PROBLEM: Record<string, string> = {
  minutes: "minutes are whole numbers from 1 to 6,000",
  title: "name the course in at most 120 characters",
  date: "the day is a date (YYYY-MM-DD)",
  future: "the day can't be in the future",
  before_issue: "the day is before this credential was issued",
};

export const logTraining = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/credentials/:credentialId/training",
  },
  async (req: LogTrainingRequest): Promise<CredentialTrainingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrainingOn(a);
      // A staff member logs against their own credential (workforce.self); anyone else needs safety.manage.
      if (!can(a, "workforce.self", null)) requirePermission(a, "safety.manage", null);
      const fileId = req.certificateFileId ?? null;
      if (fileId !== null) {
        if (!tryFromPublicId("file", fileId))
          throw coded.invalidArgument("safety_training_file_invalid", "attach a file you uploaded");
        const [f] = (await files.fileInfo({ fileIds: [fileId] })).files;
        if (!f || f.uploadedBy !== a.userID || f.purpose !== "staff_credential")
          throw coded.invalidArgument(
            "safety_training_file_invalid",
            "attach a certificate you uploaded for this credential",
          );
        if (f.status !== "clean")
          throw coded.failedPrecondition(
            "safety_training_file_invalid",
            f.status === "infected"
              ? "this file failed the virus scan"
              : "the certificate is still being checked; try again in a moment",
          );
      }
      // The callback answers the finished wire (plain JSON): a replay hands back the stored body
      // parsed from JSON, so an entity (Date fields) would come back as strings (ACA-3998).
      return write(a, "logTraining", req.idempotencyKey, async (em) => {
        const { c, staff, manage } = await credentialFor(em, a, req.credentialId);
        const all = await credentialsOf(em, [staff.id]);
        if (!isCurrentCredential(all, domainCredential(c)))
          throw coded.failedPrecondition(
            "safety_training_outside_cycle",
            "a newer credential of this kind replaced this one: log hours against that one",
          );
        const v = checkTrainingEntry(
          { minutes: req.minutes, title: req.title, doneOn: req.doneOn },
          c,
          today(),
        );
        if (!v.ok)
          throw v.problem === "before_issue" || v.problem === "future"
            ? coded.failedPrecondition("safety_training_outside_cycle", PROBLEM[v.problem] ?? "")
            : coded.invalidArgument("safety_training_invalid", PROBLEM[v.problem] ?? "");
        const t = em.create(TrainingRow, {
          id: newPublicId("credentialTraining"),
          tenantId: a.tenantID,
          credentialId: c.id,
          staffId: staff.id,
          minutes: v.minutes,
          title: v.title,
          doneOn: v.doneOn,
          certificateFileId: fileId,
          loggedBy: a.userID,
          createdAt: new Date(),
        });
        await em.flush();
        // The certificate belongs to the entry from now on (read by its uploader and safety.manage).
        if (fileId) await files.attachFiles({ fileIds: [fileId], ownerId: t.id, readers: [] });
        await recordAudit(a, a.tenantID, {
          action: "credential.training_logged",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "credential", id: c.id, label: null },
          changes: [
            { field: "trainingId", after: t.id, class: "internal" },
            { field: "minutes", after: v.minutes, class: "internal" },
            { field: "doneOn", after: v.doneOn, class: "internal" },
            { field: "certificate", after: fileId !== null, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        const entries = await em.find(
          TrainingRow,
          { credentialId: c.id },
          { orderBy: [{ doneOn: "desc" }, { createdAt: "desc" }] },
        );
        const credential = credentialWire(c, staff, all, entries);
        return {
          credential,
          entries: entries.map(entryWire),
          canLog: credential.current,
          canSetTarget: manage,
        };
      });
    }),
);

interface SetTrainingTargetRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  credentialId: string;
  /** Whole minutes, 0 to 60,000; null for no target. */
  minutesRequired: number | null;
}

export const setTrainingTarget = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/credentials/:credentialId/training-target",
  },
  async (req: SetTrainingTargetRequest): Promise<CredentialTrainingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrainingOn(a);
      requirePermission(a, "safety.manage", null);
      const target = checkTrainingTarget(req.minutesRequired);
      if (target === undefined)
        throw coded.invalidArgument(
          "safety_training_target_invalid",
          "the hours needed are whole minutes from 0 to 60,000, or none",
        );
      // As logTraining: the stored body is the finished wire, never an entity (ACA-3998).
      return write(a, "setTrainingTarget", req.idempotencyKey, async (em) => {
        const { c, staff, manage } = await credentialFor(em, a, req.credentialId);
        // ACA-3192 wave f7: the target is safety.manage's within its reach; holding the credential
        // is not enough (a manager elsewhere does not set their own), and outside it is not_found.
        if (!manage) throw notFound();
        const before = c.trainingMinutesRequired ?? null;
        c.trainingMinutesRequired = target;
        await em.flush();
        await recordAudit(a, a.tenantID, {
          action: "credential.training_target_set",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "credential", id: c.id, label: null },
          changes: [{ field: "trainingMinutesRequired", before, after: target, class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        const all = await credentialsOf(em, [staff.id]);
        const entries = await em.find(
          TrainingRow,
          { credentialId: c.id },
          { orderBy: [{ doneOn: "desc" }, { createdAt: "desc" }] },
        );
        const credential = credentialWire(c, staff, all, entries);
        return {
          credential,
          entries: entries.map(entryWire),
          canLog: credential.current,
          canSetTarget: true,
        };
      });
    }),
);
