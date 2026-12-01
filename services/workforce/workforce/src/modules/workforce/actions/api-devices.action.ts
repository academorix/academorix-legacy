import { newPublicId, withTenant } from "@academorix/db";
import { InvalidInputError } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import { can } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  assertStaffWrite,
  auditScopePath,
  checkId,
  managerCaller,
  readerCaller,
  selfCaller,
  type Caller,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { DeviceRow, type DeviceEntity } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { cleanNote } from "../functions/rules.function";
import {
  DEVICE_PLATFORMS,
  cleanDeviceLabel,
  cleanPublicKey,
  fingerprintOf,
  mayDecide,
  mayRevoke,
  type DevicePlatform,
  type DeviceStatus,
} from "../functions/rules-devices";
import { parsePublicKey } from "../functions/rules-presence";
import { isUniqueViolation } from "../functions/rules-swaps.function";

/*
 * Staff phone binding (W5): a staff member binds their own phone to their account once, a manager approves it, and only then does the
 * phone count as "their phone". Tenant and caller come from AuthData only; every endpoint refuses while the `workforce` module is
 * off. Writes authorise, then assert the module, then take the Idempotency-Key.
 *
 *   POST /workforce/devices                 ask to bind this phone: label, platform, publicKey (self)
 *   GET  /workforce/devices                 phones, newest first: status?, staffId? (view / manage all; self own)
 *   POST /workforce/devices/:id/approve     approve a request; the person's earlier active phone becomes `replaced` (manage)
 *   POST /workforce/devices/:id/reject      reject a request, optional note (manage)
 *   POST /workforce/devices/:id/revoke      end an active phone: lost phone, leaver; a manager any, a person their own (self / manage)
 *
 * Only the PUBLIC half of the phone's key is stored, with a 16-hex fingerprint; no biometric value, no device id. The key never
 * leaves the server again: reads carry the fingerprint, not the key. A manager never decides their own request unless they are the
 * academy's only manager (audited as `selfDecided`). One active phone and one open request per person; a key already in use in the
 * academy cannot bind to a second account (the refusal does not say whose). The signed challenge that USES a bound phone (and the
 * clock reading it) is the presence proof (ACA-1975, `api-presence.ts`), shared with the inspection handshake.
 *
 * A manager's decision about someone's phone checks the person's own node (ACA-2649, CTO 28 Nov):
 * `workforce.manage` on the academy root, or on a node of the staff member's branch
 * (`assertStaffWrite`); anyone else's phone is not found. A person ending their own phone needs no more.
 */

const NOTE_MAX = 500;

export interface DeviceWire {
  id: string;
  staffId: string;
  label: string;
  platform: DevicePlatform;
  /** The first 16 hex characters of the key's SHA-256: enough for a manager to tell two phones apart. */
  fingerprint: string;
  status: DeviceStatus;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  /** The manager's words to the person (a rejection or revoke reason). */
  decisionNote: string | null;
  /** Server answers: whether THIS caller may decide (approve / reject) or end it now. */
  canDecide: boolean;
  canRevoke: boolean;
}

const notFound = () => coded.notFound("workforce_device_not_found", "that phone was not found");

const noteOf = (v: unknown): string | null => {
  try {
    return cleanNote(v, "note", NOTE_MAX);
  } catch (e) {
    if (e instanceof InvalidInputError)
      throw coded.invalidArgument("workforce_note_too_long", e.message);
    throw e;
  }
};

/** Whether the caller is the academy's only `workforce.manage` holder (the self-decision rule). */
async function soleManager(a: Caller): Promise<boolean> {
  const { userIds } = await iam.effectiveHolders({ permission: "workforce.manage" });
  return !userIds.some((u) => u !== a.userID);
}

const isManager = (a: Caller): boolean => can(a, "workforce.manage", null);

function wire(r: DeviceEntity, a: Caller, sole: boolean): DeviceWire {
  const status = r.status as DeviceStatus;
  const manager = isManager(a);
  return {
    id: r.id as string,
    staffId: r.staffId as string,
    label: r.label,
    platform: r.platform as DevicePlatform,
    fingerprint: r.fingerprint,
    status,
    requestedAt: r.requestedAt.toISOString(),
    decidedBy: (r.decidedBy as string | null) ?? null,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    decisionNote: r.decisionNote ?? null,
    canDecide:
      manager &&
      status === "requested" &&
      mayDecide({ managerId: a.userID, requesterId: r.staffId as string, soleManager: sole }),
    canRevoke:
      status === "active" &&
      mayRevoke({ callerId: a.userID, ownerId: r.staffId as string, isManager: manager }),
  };
}

async function audit(
  a: Caller,
  action:
    | "workforce_device.requested"
    | "workforce_device.approved"
    | "workforce_device.rejected"
    | "workforce_device.revoked",
  r: DeviceEntity,
  before: DeviceStatus | null,
  key: string,
  extra: { selfDecided?: boolean } = {},
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: auditScopePath(a),
    target: { type: "workforce_device", id: r.id as string },
    changes: [
      ...(before ? [{ field: "status", before, after: r.status, class: "internal" as const }] : []),
      { field: "staffId", after: r.staffId as string, class: "internal" },
      { field: "platform", after: r.platform, class: "internal" },
      { field: "fingerprint", after: r.fingerprint, class: "internal" },
      ...(extra.selfDecided
        ? [{ field: "selfDecided", after: true, class: "internal" as const }]
        : []),
    ],
    idempotencyKey: key,
  });
}

// --- ask -----------------------------------------------------------------------------------------------

interface AskRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** What the person calls the phone ("Lina's iPhone"), 1 to 60 characters. */
  label: string;
  platform: DevicePlatform;
  /**
   * The PUBLIC half of the key the phone made in its secure chip: base64url, no padding. P-256 as SPKI DER or the raw
   * uncompressed point (the iOS export), or RSA of at least 2048 bits as SPKI DER.
   */
  publicKey: string;
}

export const askDevice = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/devices" },
  async (req: AskRequest): Promise<DeviceWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const label = cleanDeviceLabel(req.label);
      if (!label.ok)
        throw coded.invalidArgument(
          "workforce_device_label_invalid",
          "give the phone a name of 1 to 60 characters",
        );
      const key = cleanPublicKey(req.publicKey);
      // A key the presence proof could never verify with (not P-256 or RSA-2048+) is refused now, not at the first clock-in.
      if (!key.ok || !parsePublicKey(key.key))
        throw coded.invalidArgument(
          "workforce_device_key_invalid",
          "that is not a valid public key",
        );
      if (!DEVICE_PLATFORMS.includes(req.platform))
        throw coded.invalidArgument("workforce_device_key_invalid", "platform is ios or android");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "device:ask",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          let row: DeviceEntity;
          try {
            row = await withTenant(await getOrm(), a, async (em) => {
              const open = await em.count(DeviceRow, {
                staffId: staffId as never,
                status: "requested",
              });
              if (open > 0)
                throw coded.failedPrecondition(
                  "workforce_device_request_open",
                  "you already have a phone waiting for a manager",
                );
              const created = em.create(DeviceRow, {
                id: newPublicId("workforceDevice") as never,
                tenantId: a.tenantID as never,
                staffId: staffId as never,
                label: label.label,
                platform: req.platform,
                publicKey: key.key,
                fingerprint: fingerprintOf(key.key),
                status: "requested",
                requestedAt: now,
                decidedBy: null,
                decidedAt: null,
                decisionNote: null,
                createdAt: now,
                updatedAt: now,
              });
              await em.flush();
              return created;
            });
          } catch (e) {
            // The partial unique indexes: one open request per person (a race), one academy-wide use of a key.
            if (isUniqueViolation(e))
              throw coded.failedPrecondition(
                "workforce_device_key_in_use",
                "that phone can't be bound right now",
              );
            throw e;
          }
          await audit(a, "workforce_device.requested", row, null, req.idempotencyKey);
          return wire(row, a, false);
        },
      );
    }),
);

// --- read ----------------------------------------------------------------------------------------------

interface ListRequest {
  status?: Query<DeviceStatus>;
  /** One staff member (`usr_…`); only for `workforce.view` holders. */
  staffId?: Query<string>;
}

export const listDevices = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/devices" },
  async (req: ListRequest): Promise<{ items: DeviceWire[] }> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      if (req.staffId) checkId("user", req.staffId);
      if (!all && req.staffId && req.staffId !== self)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "missing permission workforce.view",
        );
      const staff = all ? (req.staffId ?? null) : self;
      const sole = isManager(a) ? await soleManager(a) : false;
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          DeviceRow,
          {
            ...(staff ? { staffId: staff as never } : {}),
            ...(req.status ? { status: req.status } : {}),
          },
          { orderBy: [{ requestedAt: "desc" }, { id: "desc" }], limit: 200 },
        );
        return { items: rows.map((r) => wire(r, a, sole)) };
      });
    }),
);

// --- decide --------------------------------------------------------------------------------------------

interface DecideRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** Shown to the person who asked (up to 500 characters). Never in the audit. */
  note?: string | null;
}

async function decide(req: DecideRequest, to: "active" | "rejected"): Promise<DeviceWire> {
  const a = managerCaller(true);
  await assertModuleOn(a);
  checkId("workforceDevice", req.id);
  const note = noteOf(req.note);
  const orm = await getOrm();
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `device:${to}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () => {
      const first = await withTenant(orm, a, (em) =>
        em.findOne(DeviceRow, { id: req.id as never }),
      );
      if (!first) throw notFound();
      // The phone's person's own node (ACA-2649): a phone of a branch the caller doesn't manage is not found.
      await assertStaffWrite(a, "workforce.manage", String(first.staffId), notFound);
      const sole = await soleManager(a);
      const selfDecided = (first.staffId as string) === a.userID;
      if (
        !mayDecide({ managerId: a.userID, requesterId: first.staffId as string, soleManager: sole })
      )
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "you can't decide your own phone request",
        );
      const now = new Date();
      const out = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(
          DeviceRow,
          { id: req.id as never },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );
        if (!row) throw notFound();
        if (row.status !== "requested")
          throw coded.aborted("workforce_device_closed", `that request is already ${row.status}`);
        if (to === "active") {
          // The person's earlier phone stops working in the same transaction; flushed first so the
          // one-active-phone index is never broken between the two writes.
          const earlier = await em.find(
            DeviceRow,
            { staffId: row.staffId, status: "active" },
            { lockMode: LockMode.PESSIMISTIC_WRITE },
          );
          for (const e of earlier) {
            e.status = "replaced";
            e.updatedAt = now;
          }
          await em.flush();
        }
        row.status = to;
        row.decidedBy = a.userID as never;
        row.decidedAt = now;
        row.decisionNote = note;
        row.updatedAt = now;
        await em.flush();
        return row;
      });
      await audit(
        a,
        to === "active" ? "workforce_device.approved" : "workforce_device.rejected",
        out,
        "requested",
        req.idempotencyKey,
        { selfDecided },
      );
      return wire(out, a, sole);
    },
  );
}

export const approveDevice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/devices/:id/approve",
  },
  async (req: DecideRequest): Promise<DeviceWire> => guard(() => decide(req, "active")),
);

export const rejectDevice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/devices/:id/reject",
  },
  async (req: DecideRequest): Promise<DeviceWire> => guard(() => decide(req, "rejected")),
);

export const revokeDevice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/devices/:id/revoke",
  },
  async (req: DecideRequest): Promise<DeviceWire> =>
    guard(async () => {
      // A manager may end any active phone; a person only their own (someone else's is not found).
      const { a } = readerCaller();
      await assertModuleOn(a);
      checkId("workforceDevice", req.id);
      const note = noteOf(req.note);
      const orm = await getOrm();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `device:revoke:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // Someone else's phone is decided on its person's own node (ACA-2649), before anything is locked.
          const first = await withTenant(orm, a, (em) =>
            em.findOne(DeviceRow, { id: req.id as never }),
          );
          if (!first) throw notFound();
          if (String(first.staffId) !== a.userID)
            await assertStaffWrite(a, "workforce.manage", String(first.staffId), notFound);
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              DeviceRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (
              !row ||
              row.staffId !== first.staffId ||
              !mayRevoke({
                callerId: a.userID,
                ownerId: row.staffId as string,
                isManager: isManager(a),
              })
            )
              throw notFound();
            if (row.status !== "active")
              throw coded.aborted("workforce_device_closed", `that phone is already ${row.status}`);
            row.status = "revoked";
            row.decidedBy = a.userID as never;
            row.decidedAt = now;
            row.decisionNote = note;
            row.updatedAt = now;
            await em.flush();
            return row;
          });
          await audit(a, "workforce_device.revoked", out, "active", req.idempotencyKey);
          return wire(out, a, false);
        },
      );
    }),
);
