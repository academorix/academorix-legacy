import { randomBytes } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import {
  WORKFORCE_CONTRACT_VERSION,
  type WorkforceUsePresenceProofRequest,
  type WorkforceUsePresenceProofResponse,
} from "../../../../../../platform/service-kit/contracts/workforce";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertModuleOn,
  assertStaffWrite,
  auditScopePath,
  checkId,
  managerCaller,
  moduleOn,
  selfCaller,
  type Caller,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  DeviceRow,
  PresenceChallengeRow,
  PresenceProofRow,
  type PresenceProofEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { spendProof } from "./presence";
import { cleanReason } from "./rules-clock.function";
import {
  CHALLENGE_TTL_SECONDS,
  MAX_OPEN_CHALLENGES,
  challengeVerdict,
  cleanPurpose,
  cleanSignature,
  cleanSubject,
  parsePublicKey,
  signText,
  verifySignature,
  type PresenceMethod,
  type PresencePurpose,
} from "./rules-presence";

/*
 * Presence proof (ACA-1975, CTO decision 26 Nov; design note `docs/presence-proof.md`). A staff member's bound phone (W5,
 * `api-devices.ts`) proves its owner held it and passed the phone's own Face ID or fingerprint check: the server sends a one-time
 * challenge, the phone signs it with the key its secure chip releases only after that check, and the server keeps a yes / no, the
 * device id and the time. No biometric value is ever sent, stored or logged; the signature is checked and dropped. Tenant and
 * caller come from AuthData only; every endpoint refuses while the `workforce` module is off.
 *
 *   POST /workforce/presence/challenge      a 60-second challenge for the caller's ACTIVE phone: purpose, subject? (self)
 *   POST /workforce/presence/proof          the phone's answer: challengeId, signature -> a yes / no proof (self)
 *   POST /workforce/presence/manual         a manager's entry for someone else's inspection visit: staffId, subject?, reason (manage)
 *   POST /internal/workforce/presence/use   the contract's spend (`usePresenceProof`): the caller's own proof, for a purpose
 *
 * A proof is spent once, inside five minutes, by what it was asked for: a clock-in or clock-out (`POST /workforce/clock` with
 * `proofId`) or an inspection visit (the handshake's confirm step through the contract). A bad signature is a recorded "no",
 * audited, never retried on the same challenge. Audit: `workforce_presence.proved` (verified, method, purpose, device id),
 * `workforce_presence.recorded_manually` (with the manager's reason), `workforce_presence.used` (the contract spend); ids and
 * words from closed lists only.
 */

export interface PresenceChallengeWire {
  id: string;
  /** The bound phone (`wdv_…`) that must answer. */
  deviceId: string;
  purpose: PresencePurpose;
  subject: string | null;
  expiresAt: string;
  /** The exact UTF-8 text the phone signs with its bound key (ECDSA P-256 SHA-256, or RSA PKCS#1 v1.5 SHA-256). */
  text: string;
}

export interface PresenceProofWire {
  id: string;
  staffId: string | null;
  method: PresenceMethod;
  /** The yes / no: true only for a device proof whose signature verified. A manual entry is never a yes. */
  verified: boolean;
  deviceId: string | null;
  purpose: PresencePurpose;
  subject: string | null;
  /** The server's time. */
  at: string;
  /** Whether it was already spent by the thing it proves. */
  spent: boolean;
}

const proofWire = (r: PresenceProofEntity): PresenceProofWire => ({
  id: r.id as string,
  staffId: (r.staffId as string | null) ?? null,
  method: r.method as PresenceMethod,
  verified: r.verified,
  deviceId: (r.deviceId as string | null) ?? null,
  purpose: r.purpose as PresencePurpose,
  subject: r.subject ?? null,
  at: r.at.toISOString(),
  spent: r.spentAt !== null && r.spentAt !== undefined,
});

function purposeOf(v: unknown): PresencePurpose {
  const p = cleanPurpose(v);
  if (!p)
    throw coded.invalidArgument(
      "workforce_presence_purpose_invalid",
      "purpose is clock_in, clock_out or inspection_visit",
    );
  return p;
}

function subjectOf(v: unknown): string | null {
  const s = cleanSubject(v);
  if (!s.ok)
    throw coded.invalidArgument(
      "workforce_presence_purpose_invalid",
      "subject is an id of 1 to 64 letters, digits, - or _",
    );
  return s.subject;
}

async function auditProof(
  a: Caller,
  action:
    | "workforce_presence.proved"
    | "workforce_presence.recorded_manually"
    | "workforce_presence.used",
  p: PresenceProofWire,
  key: string,
  reason: string | null = null,
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: auditScopePath(a),
    target: { type: "workforce_presence", id: p.id },
    changes: [
      { field: "staffId", after: p.staffId, class: "internal" },
      { field: "method", after: p.method, class: "internal" },
      { field: "verified", after: p.verified, class: "internal" },
      { field: "deviceId", after: p.deviceId, class: "internal" },
      { field: "purpose", after: p.purpose, class: "internal" },
      { field: "subject", after: p.subject, class: "internal" },
    ],
    reason,
    idempotencyKey: key,
  });
}

// --- challenge -----------------------------------------------------------------------------------------

interface ChallengeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** clock_in | clock_out | inspection_visit */
  purpose: PresencePurpose;
  /** What it will prove: the inspection handshake id for a visit; none for the clock. */
  subject?: string;
}

export const requestPresenceChallenge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/presence/challenge",
  },
  async (req: ChallengeRequest): Promise<PresenceChallengeWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const purpose = purposeOf(req.purpose);
      const subject = subjectOf(req.subject);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "presence:challenge",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          return withTenant(await getOrm(), a, async (em) => {
            const device = await em.findOne(DeviceRow, {
              staffId: staffId as never,
              status: "active",
            });
            if (!device)
              throw coded.failedPrecondition(
                "workforce_presence_no_device",
                "this account has no approved phone; ask a manager to approve yours",
              );
            const open = await em.count(PresenceChallengeRow, {
              staffId: staffId as never,
              usedAt: null,
              expiresAt: { $gt: now },
            });
            if (open >= MAX_OPEN_CHALLENGES)
              throw coded.resourceExhausted(
                "workforce_presence_too_many",
                "too many checks waiting; wait a minute and try again",
              );
            const id = newPublicId("workforcePresenceChallenge");
            const nonce = randomBytes(32).toString("base64url");
            const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_SECONDS * 1000);
            em.create(PresenceChallengeRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              deviceId: device.id,
              purpose,
              subject,
              nonce,
              expiresAt,
              usedAt: null,
              createdAt: now,
            });
            await em.flush();
            const deviceId = device.id as string;
            return {
              id,
              deviceId,
              purpose,
              subject,
              expiresAt: expiresAt.toISOString(),
              text: signText({
                tenantId: a.tenantID,
                challengeId: id,
                deviceId,
                purpose,
                subject,
                nonce,
                expiresAt,
              }),
            };
          });
        },
      );
    }),
);

// --- proof ---------------------------------------------------------------------------------------------

interface ProofRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The challenge (`wpc_…`) being answered. */
  challengeId: string;
  /** The bound key's signature over the challenge's `text`, base64url. Checked and dropped, never stored. */
  signature: string;
}

export const provePresence = api(
  // sensitive: the body carries a signature, which must never reach a trace (it is not stored)
  { expose: true, auth: true, method: "POST", path: "/workforce/presence/proof", sensitive: true },
  async (req: ProofRequest): Promise<PresenceProofWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforcePresenceChallenge", req.challengeId);
      const signature = cleanSignature(req.signature);
      if (!signature)
        throw coded.invalidArgument(
          "workforce_presence_signature_invalid",
          "the signature is not base64url of a usable length",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `presence:proof:${req.challengeId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await em.findOne(
              PresenceChallengeRow,
              { id: req.challengeId as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const v = challengeVerdict({
              challenge: c
                ? { staffId: c.staffId as string, expiresAt: c.expiresAt, usedAt: c.usedAt ?? null }
                : null,
              callerId: staffId,
              now,
            });
            if (v === "not_found" || !c)
              throw coded.notFound(
                "workforce_presence_challenge_not_found",
                "that check was not found",
              );
            if (v === "used")
              throw coded.aborted(
                "workforce_presence_challenge_used",
                "that check was already answered; start a new one",
              );
            if (v === "expired")
              throw coded.failedPrecondition(
                "workforce_presence_challenge_expired",
                "that check expired; start a new one",
              );
            // The phone the challenge was sent to, still the person's active phone; anything else is a recorded "no".
            const device = await em.findOne(DeviceRow, { id: c.deviceId });
            const key =
              device && device.status === "active" && (device.staffId as string) === staffId
                ? parsePublicKey(device.publicKey)
                : null;
            const text = signText({
              tenantId: a.tenantID,
              challengeId: c.id as string,
              deviceId: c.deviceId as string,
              purpose: c.purpose as PresencePurpose,
              subject: c.subject ?? null,
              nonce: c.nonce,
              expiresAt: c.expiresAt,
            });
            const verified = key !== null && verifySignature(key, text, signature);
            c.usedAt = now;
            const row = em.create(PresenceProofRow, {
              id: newPublicId("workforcePresenceProof") as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              method: "device",
              verified,
              deviceId: c.deviceId,
              challengeId: c.id,
              purpose: c.purpose,
              subject: c.subject ?? null,
              at: now,
              recordedBy: null,
              reason: null,
              spentAt: null,
              spentRef: null,
              createdAt: now,
            });
            await em.flush();
            return proofWire(row);
          });
          await auditProof(a, "workforce_presence.proved", out, req.idempotencyKey);
          return out;
        },
      );
    }),
);

// --- a manager's entry ---------------------------------------------------------------------------------

interface ManualRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The staff member (`usr_…`) whose presence the manager records. Never the manager themself. */
  staffId: string;
  /** Only inspection_visit: a clock event without a phone is `POST /workforce/clock/manual`. */
  purpose: PresencePurpose;
  /** The inspection handshake id, when known. */
  subject?: string;
  /** Why the phone could not answer (10 to 500 characters); kept with the entry and in the audit. */
  reason: string;
}

export const recordManualPresence = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/presence/manual" },
  async (req: ManualRequest): Promise<PresenceProofWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      const staffId = checkId("user", req.staffId);
      const purpose = purposeOf(req.purpose);
      if (purpose !== "inspection_visit")
        throw coded.invalidArgument(
          "workforce_presence_purpose_invalid",
          "a manual entry is for an inspection visit; a clock event is entered at /workforce/clock/manual",
        );
      const subject = subjectOf(req.subject);
      const r = cleanReason(req.reason);
      if (!r.ok)
        throw coded.invalidArgument(
          r.why === "required" ? "workforce_reason_required" : "workforce_note_too_long",
          r.why === "required"
            ? "a reason of 10 to 500 characters is required"
            : "the reason is at most 500 characters",
        );
      if (staffId === a.userID)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "you can't record your own presence; ask another manager",
        );
      const staffNotFound = () =>
        coded.notFound("workforce_staff_not_found", "staff member not found");
      if (!(await iam.activeStaff({ userIds: [staffId] })).userIds.includes(staffId))
        throw staffNotFound();
      // The record's own node (ACA-2649): the staff member's, whose branch the caller must manage.
      await assertStaffWrite(a, "workforce.manage", staffId, staffNotFound);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "presence:manual",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(PresenceProofRow, {
              id: newPublicId("workforcePresenceProof") as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              method: "manual",
              verified: false,
              deviceId: null,
              challengeId: null,
              purpose,
              subject,
              at: now,
              recordedBy: a.userID as never,
              reason: r.reason,
              spentAt: null,
              spentRef: null,
              createdAt: now,
            });
            await em.flush();
            return proofWire(row);
          });
          await auditProof(
            a,
            "workforce_presence.recorded_manually",
            out,
            req.idempotencyKey,
            r.reason,
          );
          return out;
        },
      );
    }),
);

// --- the contract: spend a proof -----------------------------------------------------------------------

export const usePresenceProof = api(
  { expose: false, auth: true, method: "POST", path: "/internal/workforce/presence/use" },
  async (req: WorkforceUsePresenceProofRequest): Promise<WorkforceUsePresenceProofResponse> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      checkId("workforcePresenceProof", req.proofId);
      const purpose = purposeOf(req.purpose);
      const subject = subjectOf(req.subject);
      const ref = cleanSubject(req.ref);
      if (!ref.ok)
        throw coded.invalidArgument(
          "workforce_presence_purpose_invalid",
          "ref is an id of 1 to 64 letters, digits, - or _",
        );
      if (!(await moduleOn(a)))
        return {
          version: WORKFORCE_CONTRACT_VERSION,
          moduleOn: false,
          accepted: false,
          refusal: null,
          proof: null,
        };
      const now = new Date();
      const r = await withTenant(await getOrm(), a, (em) =>
        spendProof(em, {
          proofId: req.proofId,
          callerId: a.userID,
          purpose,
          subject,
          ref: ref.subject ?? subject ?? req.proofId,
          now,
          acceptManual: req.acceptManual === true,
        }),
      );
      if (r.verdict !== "ok")
        return {
          version: WORKFORCE_CONTRACT_VERSION,
          moduleOn: true,
          accepted: false,
          refusal: r.verdict,
          proof: null,
        };
      await auditProof(
        a,
        "workforce_presence.used",
        {
          id: r.proof.proofId,
          staffId: a.userID,
          method: r.proof.method,
          verified: r.proof.verified,
          deviceId: r.proof.deviceId,
          purpose,
          subject,
          at: r.proof.at.toISOString(),
          spent: true,
        },
        `presence:use:${r.proof.proofId}`,
      );
      return {
        version: WORKFORCE_CONTRACT_VERSION,
        moduleOn: true,
        accepted: true,
        refusal: null,
        proof: {
          proofId: r.proof.proofId,
          method: r.proof.method,
          verified: r.proof.verified,
          deviceId: r.proof.deviceId,
          at: r.proof.at.toISOString(),
        },
      };
    }),
);
