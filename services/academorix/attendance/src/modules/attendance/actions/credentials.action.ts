import { isWithin } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { CacheKeyExists } from "encore.dev/storage/cache";
import { people, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requireOnNode, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { applyMark, durable, ensureRegister } from "./api.action";
import { recordAudit } from "../functions/audit-publish.function";
import { tapDebounce } from "../services/tap-debounce.service";
import {
  checkInMark,
  CREDENTIAL_KINDS,
  HOLDER_KINDS,
  inCheckinWindow,
  nextCredentialStatus,
  normaliseUid,
  uidHash,
  type CredentialAction,
} from "../functions/credential-rules.function";
import {
  AccessCredentialRow,
  CheckinLogRow,
  GateRow,
  MarkRow,
  type AccessCredential,
} from "../../../database/entities/entities";
import { memberCheckedIn } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { lateAfterMinutes } from "../listeners/settings-read.listener";
import { gate as moduleGate } from "./gate";

/*
 * Gate check-in (blueprint §13.7). Desk staff (`reception.checkin`) issue credentials and
 * manage gates; a gate reader (an academy API key holding `reception.checkin`, or a signed-in
 * desk member's phone) posts `{ uid, gateId }` and the holder is marked present on today's
 * session. Credentials are academy-wide (scoped to the root); gates and the tap log belong to
 * a branch. Another academy's UID is simply unknown here: `not_found`.
 */

type Caller = AuthData & { tenantID: string };
type Session = Awaited<ReturnType<typeof scheduling.sessionInfo>>;

/**
 * `reception.checkin` on `scopePath`. Credentials are academy-wide (scoped to the root), so their
 * writes check on the academy root: a desk grant on one branch never issues or changes a band
 * that opens every branch's gates (ACA-2649). Without `scopePath`, held anywhere (the door).
 */
function requireDesk(a: AuthData, scopePath: string | null): void {
  if (!can(a, "reception.checkin", scopePath))
    throw coded.permissionDenied(
      "attendance_your_role_cannot_manage_check",
      "your role can't manage check-in credentials",
    );
}

export interface CredentialWire {
  id: string;
  kind: string;
  holderKind: string;
  holderId: string;
  status: string;
  /** The last 4 characters of the UID (never the whole value). */
  uidLast4: string;
  replacedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GateWire {
  id: string;
  label: string;
  scopePath: string;
  status: string;
}

function credentialWire(c: AccessCredential): CredentialWire {
  return {
    id: c.id,
    kind: c.kind,
    holderKind: c.holderKind,
    holderId: c.holderId,
    status: c.status,
    uidLast4: c.uidLast4,
    replacedBy: (c.replacedBy as string | null) ?? null,
    createdAt: new Date(c.createdAt).toISOString(),
    updatedAt: new Date(c.updatedAt).toISOString(),
  };
}

function parseUid(uid: string): string {
  const n = normaliseUid(uid ?? "");
  if (!n)
    throw coded.invalidArgument("attendance_uid_is_4_64_letters", "uid is 4–64 letters or digits");
  return n;
}

/** The holder exists in this academy (people / staff ids are tenant-scoped). */
async function checkHolder(kind: string, id: string): Promise<void> {
  if (!(HOLDER_KINDS as readonly string[]).includes(kind))
    throw coded.invalidArgument(
      "attendance_holderkind_is_athlete_or_staff",
      "holderKind is athlete or staff",
    );
  if (kind === "athlete") {
    const found = await people
      .athleteSummaries({ ids: [id] })
      .then((r) => r.athletes.length > 0)
      .catch(() => false);
    if (!found) throw coded.notFound("attendance_athlete_not_found", "athlete not found");
  } else {
    // shortcut: staff ids are prefix-checked only; look them up once a staff read model lands here.
    fromPublicId("staff", id);
  }
}

/** Create a live credential row for `uid` (the unique index refuses a second live one). */
async function insertCredential(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  a: Caller,
  root: { id: string; path: string },
  uid: string,
  kind: string,
  holderKind: string,
  holderId: string,
  status: "issued" | "active",
): Promise<AccessCredential> {
  const hash = uidHash(uid);
  const live = await em.findOne(
    AccessCredentialRow,
    { uidHash: hash, status: { $in: ["issued", "active"] } },
    { filters: { scope: false } },
  );
  if (live)
    throw coded.alreadyExists(
      "attendance_this_band_is_already_in_use",
      "this band is already in use — report it lost first",
    );
  const now = new Date();
  return em.create(AccessCredentialRow, {
    id: newPublicId("accessCredential") as never,
    tenantId: a.tenantID as never,
    scopeId: root.id as never,
    scopePath: root.path,
    uidHash: hash,
    uidLast4: uid.slice(-4),
    kind,
    holderKind,
    holderId,
    status,
    replacedBy: null,
    issuedBy: a.userID as never,
    createdAt: now,
    updatedAt: now,
  });
}

// --- credentials --------------------------------------------------------------------------------

/** The academy's credentials (optionally one holder's), newest first. */
export const listCredentials = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/attendance/credentials",
  },
  async (req: { holderId?: Query<"holderId"> }): Promise<{ credentials: CredentialWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await moduleGate.requireModule("credentials", a.tenantID);
      if (!can(a, "reception.use", null) && !can(a, "reception.checkin", null))
        throw coded.permissionDenied(
          "attendance_your_role_cannot_see_check",
          "your role can't see check-in credentials",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          AccessCredentialRow,
          req.holderId ? { holderId: req.holderId } : {},
          { filters: { scope: false }, orderBy: { createdAt: "desc" }, limit: 500 },
        );
        return { credentials: rows.map(credentialWire) };
      });
    }),
);

/** Issue a band / card / QR to an athlete or staff member (status `issued`). */
export const issueCredential = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/attendance/credentials" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    uid: string;
    kind: string;
    holderKind: string;
    holderId: string;
  }): Promise<CredentialWire> =>
    guard(async () => {
      const a = tenantCaller();
      await moduleGate.requireModule("credentials", a.tenantID);
      requireDesk(a, null);
      const uid = parseUid(req.uid);
      if (!(CREDENTIAL_KINDS as readonly string[]).includes(req.kind))
        throw coded.invalidArgument("attendance_kind_is_nfc_or_qr", "kind is nfc or qr");
      const root = await tenancy.rootScope();
      requireDesk(a, root.path);
      await checkHolder(req.holderKind, req.holderId);
      const { result, fresh } = await durable(
        a,
        "issueCredential",
        req.idempotencyKey,
        async (em) =>
          credentialWire(
            await insertCredential(
              em,
              a,
              root,
              uid,
              req.kind,
              req.holderKind,
              req.holderId,
              "issued",
            ),
          ),
      );
      if (fresh)
        await recordAudit(a, a.tenantID, {
          action: "access_credential.issued",
          scopePath: root.path,
          target: { type: "access_credential", id: result.id },
          changes: [{ field: "status", after: "issued", class: "public" }],
          idempotencyKey: req.idempotencyKey,
        });
      return result;
    }),
);

const credentialNotFound = () =>
  coded.notFound("attendance_credential_not_found", "credential not found");

async function transition(
  action: CredentialAction,
  req: { idempotencyKey: string; id: string; uid?: string },
): Promise<CredentialWire> {
  const a = tenantCaller();
  await moduleGate.requireModule("credentials", a.tenantID);
  requireDesk(a, null);
  fromPublicId("accessCredential", req.id);
  const newUid = action === "replace" ? parseUid(req.uid ?? "") : null;
  const root = action === "replace" ? await tenancy.rootScope() : null;
  const { result, fresh } = await durable(
    a,
    `credential:${action}`,
    req.idempotencyKey,
    async (em) => {
      const c = await em.findOne(
        AccessCredentialRow,
        { id: req.id as never },
        { filters: { scope: false } },
      );
      if (!c) throw credentialNotFound();
      // On the credential's own node (the root): outside the caller's grant it is not found.
      requireOnNode(a, "reception.checkin", c.scopePath, credentialNotFound);
      const next = nextCredentialStatus(c.status, action);
      if (next === null)
        throw coded.failedPrecondition(
          "attendance_credential_cannot_be_changed",
          `a ${c.status} credential can't be changed that way`,
        );
      if (next === "same")
        return { before: c.status, scopePath: c.scopePath, wire: credentialWire(c) };
      const before = c.status;
      // The old row keeps its taps (history); a replacement is handed over in person, so it is live at once.
      if (action === "replace") {
        // Retire the old row first so a band re-used for its own replacement passes the live-UID check.
        c.status = next;
        c.updatedAt = new Date();
        await em.flush();
        const replacement = await insertCredential(
          em,
          a,
          root!,
          newUid!,
          c.kind,
          c.holderKind,
          c.holderId,
          "active",
        );
        c.replacedBy = replacement.id as never;
        await em.flush();
        return { before, scopePath: c.scopePath, wire: credentialWire(replacement) };
      }
      c.status = next;
      c.updatedAt = new Date();
      await em.flush();
      return { before, scopePath: c.scopePath, wire: credentialWire(c) };
    },
  );
  if (fresh && result.before !== result.wire.status)
    await recordAudit(a, a.tenantID, {
      action: `access_credential.${action === "reportLost" ? "reported_lost" : `${action}d`}`,
      scopePath: result.scopePath,
      target: { type: "access_credential", id: req.id },
      changes: [
        {
          field: "status",
          before: result.before,
          after: action === "replace" ? "replaced" : result.wire.status,
          class: "public",
        },
      ],
      idempotencyKey: req.idempotencyKey,
    });
  return result.wire;
}

type TransitionRequest = { idempotencyKey: Header<"Idempotency-Key">; id: string };

/** issued → active (the holder has the band). A second call is a no-op. */
export const activateCredential = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/attendance/credentials/:id/activate",
  },
  async (req: TransitionRequest): Promise<CredentialWire> =>
    guard(() => transition("activate", req)),
);

/** The holder lost it: taps are refused from now on; history stays. */
export const reportCredentialLost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/attendance/credentials/:id/report-lost",
    // A lost band must stop working at once, plan or no plan (platform/service-kit/read-only.ts SAFETY_ALWAYS).
    tags: ["safety-always"],
  },
  async (req: TransitionRequest): Promise<CredentialWire> =>
    guard(() => transition("reportLost", req)),
);

/** Revoke (taps refused; history stays). A second call is a no-op. */
export const revokeCredential = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/attendance/credentials/:id/revoke",
    tags: ["safety-always"],
  },
  async (req: TransitionRequest): Promise<CredentialWire> => guard(() => transition("revoke", req)),
);

/** Replace with a new band: the old one becomes `replaced`, the new one is returned `active`. */
export const replaceCredential = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/credentials/:id/replace",
  },
  async (req: TransitionRequest & { uid: string }): Promise<CredentialWire> =>
    guard(() => transition("replace", req)),
);

// --- gates ----------------------------------------------------------------------------------------

/** Gates the caller can check in at. */
export const listGates = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/attendance/gates",
  },
  async (): Promise<{ gates: GateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await moduleGate.requireModule("credentials", a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          GateRow,
          { status: "active" },
          { filters: { scope: false }, orderBy: { label: "asc" } },
        );
        return {
          gates: rows
            .filter(
              (g) =>
                can(a, "reception.checkin", g.scopePath) || can(a, "reception.use", g.scopePath),
            )
            .map((g) => ({ id: g.id, label: g.label, scopePath: g.scopePath, status: g.status })),
        };
      });
    }),
);

/** Add a gate on a branch (a node inside the caller's `reception.checkin` grant). */
export const createGate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/attendance/gates" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    scopeId: string;
    label: string;
  }): Promise<GateWire> =>
    guard(async () => {
      const a = tenantCaller();
      await moduleGate.requireModule("credentials", a.tenantID);
      const label = req.label?.trim() ?? "";
      if (!label || label.length > 60)
        throw coded.invalidArgument(
          "attendance_label_is_1_60_characters",
          "label is 1–60 characters",
        );
      const node = await tenancy.resolveScope({ scopeId: req.scopeId });
      if (!can(a, "reception.checkin", node.path))
        throw coded.permissionDenied(
          "attendance_your_role_cannot_add_gates",
          "your role can't add gates here",
        );
      const { result, fresh } = await durable(a, "createGate", req.idempotencyKey, async (em) => {
        const g = em.create(GateRow, {
          id: newPublicId("gate") as never,
          tenantId: a.tenantID as never,
          scopeId: node.id as never,
          scopePath: node.path,
          label,
          status: "active",
          createdAt: new Date(),
        });
        return { id: g.id, label, scopePath: node.path, status: "active" };
      });
      if (fresh)
        await recordAudit(a, a.tenantID, {
          action: "gate.created",
          scopePath: node.path,
          target: { type: "gate", id: result.id, label },
          idempotencyKey: req.idempotencyKey,
        });
      return result;
    }),
);

// --- check-in -----------------------------------------------------------------------------------

export interface CheckInResultWire {
  /** checked_in · already (repeat tap / marked) · no_session · refused (lost / revoked band). */
  outcome: "checked_in" | "already" | "no_session" | "refused";
  holderKind: string;
  holderId: string;
  eventId: string | null;
  credentialStatus: string;
}

/**
 * `POST /attendance/check-in` — a tap at a gate. Resolves the UID in the caller's academy,
 * finds the holder's session in the check-in window at this gate's branch, and marks them
 * present (`method` = the credential's kind). Repeat taps within a minute are debounced.
 */
export const checkIn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/check-in",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    uid: string;
    gateId: string;
  }): Promise<CheckInResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await moduleGate.requireModule("credentials", a.tenantID);
      const uid = parseUid(req.uid);
      fromPublicId("gate", req.gateId);
      const orm = await getOrm();
      const found = await withTenant(orm, a, async (em) => ({
        gate: await em.findOne(
          GateRow,
          { id: req.gateId as never, status: "active" },
          { filters: { scope: false } },
        ),
        cred: await em.findOne(
          AccessCredentialRow,
          { uidHash: uidHash(uid) },
          { filters: { scope: false }, orderBy: { createdAt: "desc" } },
        ),
      }));
      if (!found.gate) throw coded.notFound("attendance_gate_not_found", "gate not found");
      if (!can(a, "reception.checkin", found.gate.scopePath))
        throw coded.permissionDenied(
          "attendance_this_caller_cannot_check_members",
          "this caller can't check members in at this gate",
        );
      if (!found.cred)
        throw coded.notFound("attendance_credential_not_found", "credential not found");
      const gate = found.gate;
      const cred = found.cred;
      const base = {
        holderKind: cred.holderKind,
        holderId: cred.holderId,
        credentialStatus: cred.status,
      };

      if (cred.status === "active") {
        try {
          await tapDebounce.setIfNotExists({ tenant: a.tenantID, credential: cred.id }, "1");
        } catch (e) {
          // Debounced — unless this is a replay of the same key, which answers as it did first.
          if (e instanceof CacheKeyExists)
            return (
              await durable(a, "checkIn", req.idempotencyKey, async () => ({
                ...base,
                outcome: "already" as const,
                eventId: null,
              }))
            ).result;
          // The cache is best-effort: a miss here only means no debounce.
        }
      }

      // The holder's session at this branch that is open for check-in now.
      let session: Session | undefined;
      if (cred.status === "active" && cred.holderKind === "athlete") {
        const now = Date.now();
        const { sessions } = await scheduling.sessionsBetween({
          from: new Date(now).toISOString(),
          to: new Date(now + 30 * 60_000 + 1).toISOString(),
        });
        session = sessions
          .filter(
            (s) =>
              inCheckinWindow(s.event, now) &&
              isWithin(s.scopePath, gate.scopePath) &&
              s.roster.some((r) => r.athleteId === cred.holderId),
          )
          .sort((x, y) => Date.parse(x.event.startsAt) - Date.parse(y.event.startsAt))[0];
      }

      const lateAfter = session ? await lateAfterMinutes(a.tenantID, session.team.id) : 0;
      const { result, fresh } = await durable(a, "checkIn", req.idempotencyKey, async (em) => {
        let outcome: CheckInResultWire["outcome"];
        if (cred.status !== "active") outcome = "refused";
        else if (cred.holderKind === "staff") outcome = "checked_in";
        else if (!session) outcome = "no_session";
        else {
          const reg = await ensureRegister(em, a, session);
          await em.flush();
          const mark = await em.findOne(MarkRow, {
            eventId: reg.eventId,
            athleteId: cred.holderId as never,
          });
          if (reg.state === "confirmed" || mark?.status === "present" || mark?.status === "late")
            outcome = "already";
          else {
            applyMark(em, a, reg, new Map(mark ? [[cred.holderId, mark]] : []), {
              athleteId: cred.holderId,
              ...checkInMark(session.event.startsAt, Date.now(), lateAfter),
              method: cred.kind,
            });
            reg.version += 1;
            reg.updatedAt = new Date();
            outcome = "checked_in";
          }
        }
        em.create(CheckinLogRow, {
          id: newPublicId("checkinLog") as never,
          tenantId: a.tenantID as never,
          scopeId: gate.scopeId,
          scopePath: gate.scopePath,
          gateId: gate.id,
          credentialId: cred.id,
          holderKind: cred.holderKind,
          holderId: cred.holderId,
          outcome,
          eventId: (session?.event.id ?? null) as never,
          method: cred.kind,
          at: new Date(),
        });
        await em.flush();
        return { ...base, outcome, eventId: session?.event.id ?? null } as CheckInResultWire;
      });

      if (fresh && result.outcome === "checked_in") {
        await memberCheckedIn.publish({
          version: 1,
          dedupeKey: `checkin:${a.tenantID}:${req.idempotencyKey}`,
          tenantId: a.tenantID,
          gateId: gate.id,
          scopePath: session?.scopePath ?? gate.scopePath,
          holderKind: cred.holderKind as "athlete" | "staff",
          holderId: cred.holderId,
          eventId: result.eventId,
          method: cred.kind as "nfc" | "qr",
          occurredAt: new Date().toISOString(),
        });
        if (session)
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, session.scopePath, "attendance", session.event.id, "update"),
            ),
          );
      }
      return result;
    }),
);
