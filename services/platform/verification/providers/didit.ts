import { createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";

import {
  PARTY_ROLES,
  type BusinessFacts,
  type BusinessVerificationProvider,
  type CaseStatus,
  type CreateBusinessSessionInput,
  type CreateIndividualSessionInput,
  type DeleteEvidenceInput,
  type IndividualFacts,
  type IndividualVerificationProvider,
  type PartyRole,
  type PartyUpdate,
  type ProviderSession,
  type ProviderUpdate,
  type Reason,
  type VerifiedWebhook,
} from "../domain";

/*
 * Didit adapter — KYC (User Verification) and KYB (Business Verification) on one API (v3).
 * Checked against docs.didit.me on 2026-10-16:
 *   - POST   /v3/session/                     create a session; the workflow decides KYC vs KYB
 *   - GET    /v3/session/{id}/decision/       the authoritative decision (V3 plural arrays)
 *   - DELETE /v3/session/{id}/delete/         delete a session + its media (a KYB parent also
 *                                             deletes the child KYC sessions it created)
 *   - webhooks: `X-Signature` = HMAC-SHA256 over the exact raw body; `X-Signature-V2` = over the
 *     sorted, compact, Unicode-preserved JSON; both cover the whole body including `decision`.
 *     The deprecated `X-Signature-Simple` covers only four envelope fields — NOT accepted here.
 *     Replay window 300 s on the body's signed `timestamp`; idempotency on `event_id`.
 *
 * Provider status names, warning codes and field names stop in this file. What leaves it is the
 * normalized `ProviderUpdate`: statuses, safe reason codes and minimized facts. Names, dates of
 * birth, document / registration / tax numbers and media URLs are read only to derive a fact
 * (adult yes / no, last 4) and are never returned.
 */

const BASE = "https://verification.didit.me";
const REPLAY_WINDOW_S = 300;
const TIMEOUT_MS = 10_000;

export interface DiditCredentials {
  apiKey: string | undefined;
  webhookSecret: string | undefined;
  kycWorkflowId: string | undefined;
  kybWorkflowId: string | undefined;
}

/* ---- status + reason mapping ---------------------------------------------------------------- */

const STATUS: Record<string, { status: CaseStatus; reason: Reason | null }> = {
  "not started": { status: "session_created", reason: null },
  "in progress": { status: "in_progress", reason: null },
  "not finished": { status: "in_progress", reason: null },
  "awaiting user": { status: "awaiting_user", reason: null },
  resubmitted: { status: "awaiting_user", reason: null },
  "resub requested": { status: "awaiting_user", reason: null },
  "in review": { status: "needs_review", reason: "manual_review_required" },
  approved: { status: "verified", reason: null },
  declined: { status: "rejected", reason: null },
  abandoned: { status: "cancelled", reason: "abandoned" },
  expired: { status: "expired", reason: null },
  "kyc expired": { status: "expired", reason: "document_expired" },
};

/** Didit status label (any case, `_` or space) → ours; null = unknown (the event is ignored). */
export function mapDiditStatus(s: string): { status: CaseStatus; reason: Reason | null } | null {
  return STATUS[s.trim().toLowerCase().replace(/_/g, " ")] ?? null;
}

/** Didit warning `risk` codes → safe / restricted reason codes. Unknown codes are dropped. */
export function mapDiditRisk(risk: string): Reason | null {
  const r = risk.toUpperCase();
  if (r.includes("DUPLICAT")) return "possible_duplicate";
  if (r.includes("EXPIRED")) return "document_expired";
  if (r.includes("LIVENESS") || r.includes("SPOOF")) return "liveness_failed";
  if (r.includes("FACE")) return "face_match_failed";
  if (r.includes("NOT_SUPPORTED") || r.includes("UNSUPPORTED")) return "unsupported_document";
  if (r.includes("MISMATCH") || r.includes("INCONSISTEN") || r.includes("TAMPER"))
    return "data_mismatch";
  if (
    r.includes("BLUR") ||
    r.includes("UNREADABLE") ||
    r.includes("QUALITY") ||
    r.includes("NOT_DETECTED")
  )
    return "document_unreadable";
  return null;
}

const DOC_TYPES: Record<string, string> = {
  passport: "passport",
  "identity card": "id_card",
  "id card": "id_card",
  "driver's license": "driving_licence",
  "drivers license": "driving_licence",
  "driving license": "driving_licence",
  "residence permit": "residence_permit",
};

/** Didit key-people roles → ours (a person may hold several). */
export function mapDiditRole(role: string): PartyRole {
  const r = role.trim().toLowerCase();
  if (r === "ubo") return "ubo";
  if (["shareholder", "investor", "beneficiary", "settlor", "protector"].includes(r))
    return "shareholder";
  if (["director", "non_executive_director", "chairman"].includes(r)) return "director";
  if (["representative", "authorized_signatory", "authorised_signatory"].includes(r))
    return "authorized_representative";
  return "officer";
}

/* ---- signatures ----------------------------------------------------------------------------- */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Didit's canonical JSON: keys sorted recursively, compact, Unicode preserved, whole floats as ints. */
export function diditCanonicalJson(v: unknown): string {
  const canon = (x: unknown): Json => {
    if (Array.isArray(x)) return x.map(canon);
    if (x !== null && typeof x === "object")
      return Object.fromEntries(
        Object.keys(x as object)
          .sort()
          .map((k) => [k, canon((x as Record<string, unknown>)[k])]),
      );
    return x as Json;
  };
  return JSON.stringify(canon(v));
}

const hmac = (secret: string, data: string): string =>
  createHmac("sha256", secret).update(data, "utf8").digest("hex");

/** `X-Signature`: over the exact raw body bytes. */
export const diditRawSignature = (secret: string, rawBody: string): string => hmac(secret, rawBody);

/** `X-Signature-V2`: over the canonical JSON of the parsed body. */
export const diditV2Signature = (secret: string, body: unknown): string =>
  hmac(secret, diditCanonicalJson(body));

/* ---- payload normalization ------------------------------------------------------------------ */

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const arr = (v: unknown): Obj[] =>
  Array.isArray(v) ? v.map(obj).filter((x): x is Obj => !!x) : [];
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

function isAdultOn(dob: string | undefined, now: Date): boolean | undefined {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return undefined;
  const [y, m, d] = dob.split("-").map(Number) as [number, number, number];
  const eighteenth = Date.UTC(y + 18, m - 1, d);
  return now.getTime() >= eighteenth;
}

function warningReasons(features: Obj[]): Reason[] {
  const out: Reason[] = [];
  for (const f of features)
    for (const w of arr(f.warnings)) {
      const risk = str(w.risk);
      const mapped = risk ? mapDiditRisk(risk) : null;
      if (mapped) out.push(mapped);
    }
  return out;
}

/** Minimized person facts from a V3 decision; the inputs (DOB, names, numbers) are dropped here. */
export function individualFacts(decision: Obj, now: Date): IndividualFacts {
  const id = arr(decision.id_verifications)[0];
  if (!id) return {};
  const docType = str(id.document_type)?.toLowerCase();
  const facts: IndividualFacts = {};
  const country = str(id.issuing_state);
  if (country && /^[A-Z]{3}$/.test(country)) facts.documentCountry = country;
  if (docType) facts.documentType = DOC_TYPES[docType] ?? "other";
  const expiry = str(id.expiration_date);
  if (expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) facts.documentExpiry = expiry;
  const adult = isAdultOn(str(id.date_of_birth), now);
  if (adult !== undefined) facts.isAdult = adult;
  return facts;
}

const INACTIVE = [
  "dissolved",
  "struck_off",
  "struck off",
  "inactive",
  "liquidation",
  "in liquidation",
  "closed",
  "cancelled",
  "revoked",
  "suspended",
];

/** Minimized business facts from a KYB decision (registry provenance kept; numbers reduced to last 4). */
export function businessFacts(decision: Obj): BusinessFacts {
  const reg = arr(decision.registry_checks)[0];
  const company = obj(reg?.company);
  if (!company) return {};
  const facts: BusinessFacts = {};
  const name = str(company.company_name);
  if (name) facts.legalName = name.slice(0, 200);
  const number = str(company.registration_number)?.replace(/\s+/g, "");
  if (number) facts.registrationLast4 = number.slice(-4);
  const country = str(company.country_code);
  if (country) facts.registryCountry = country.toUpperCase().slice(0, 6);
  const rs = str(company.registry_status)?.toLowerCase();
  facts.registryStatus =
    rs === "active" ? "active" : rs && INACTIVE.includes(rs) ? "inactive" : "unknown";
  facts.fromRegistry = company.is_from_registry === true && str(company.fetch_status) !== "failed";
  const vs = str(company.verification_status);
  facts.registryVerified = vs === "verified" ? true : vs === "failed" ? false : null;
  const own = obj(company.ownership);
  facts.ownershipComplete =
    !!own && str(own.status) === "delivered" && own.direct_ownership_complete === true;
  return facts;
}

/** Key people with their verification linkage; no name, email, phone or date of birth leaves. */
export function businessParties(decision: Obj): PartyUpdate[] | null {
  const kp = arr(decision.key_people_checks)[0];
  if (!kp) return null;
  const submitted = arr(obj(kp.submitted)?.parties);
  const out: PartyUpdate[] = [];
  for (const p of submitted) {
    const id = str(p.uuid);
    if (!id) continue;
    const company = str(p.entity_type) === "company";
    const roleList = Array.isArray(p.roles) ? p.roles.map(str) : [str(p.role)];
    const roles = uniq(roleList.filter((r): r is string => !!r).map(mapDiditRole)).filter((r) =>
      PARTY_ROLES.includes(r),
    );
    const pct = typeof p.ownership_percent === "number" ? p.ownership_percent : null;
    const childSessionId = str(company ? p.kyb_sub_session_id : p.kyc_session_id) ?? null;
    const childStatusLabel = str(company ? p.kyb_sub_session_status : p.kyc_session_status);
    out.push({
      providerPartyId: id,
      entityType: company ? "company" : "person",
      roles,
      ownershipBp: pct === null || pct < 0 || pct > 100 ? null : Math.round(pct * 100),
      source: str(p.source)?.toUpperCase() === "USER" ? "declared" : "registry",
      requiresVerification: p.requires_verification === true,
      skipped: p.is_skipped === true,
      childSessionId,
      childStatus: childStatusLabel ? (mapDiditStatus(childStatusLabel)?.status ?? null) : null,
      childDeleted: (company ? p.kyb_sub_session_deleted : p.kyc_session_deleted) === true,
    });
  }
  return out;
}

/** Normalize a session status + optional decision into our update. */
export function normalizeDidit(
  input: {
    sessionId: string;
    business: boolean;
    status: string;
    decision: Obj | null;
    occurredAt: Date;
  },
  now: Date,
): ProviderUpdate | null {
  const mapped = mapDiditStatus(input.status);
  if (!mapped) return null;
  const d = input.decision;
  const reasons: Reason[] = mapped.reason ? [mapped.reason] : [];
  if (d && !input.business)
    reasons.push(
      ...warningReasons([
        ...arr(d.id_verifications),
        ...arr(d.liveness_checks),
        ...arr(d.face_matches),
        ...arr(d.nfc_verifications),
      ]),
    );
  return {
    sessionId: input.sessionId,
    kind: input.business ? "business" : "individual",
    status: mapped.status,
    reasons: uniq(reasons),
    occurredAt: input.occurredAt,
    facts: d ? (input.business ? businessFacts(d) : individualFacts(d, now)) : null,
    parties: d && input.business ? businessParties(d) : null,
  };
}

/* ---- the adapter ---------------------------------------------------------------------------- */

export class DiditNotConfiguredError extends Error {
  constructor(what: string) {
    super(`didit is not configured (${what})`);
    this.name = "DiditNotConfiguredError";
  }
}

export class DiditHttpError extends Error {
  constructor(
    readonly op: string,
    readonly status: number,
  ) {
    super(`didit ${op} failed: ${status}`);
    this.name = "DiditHttpError";
  }
}

export type DiditProvider = IndividualVerificationProvider & BusinessVerificationProvider;

export function didit(creds: () => DiditCredentials, fetchFn: typeof fetch = fetch): DiditProvider {
  const apiKey = (): string => {
    const k = creds().apiKey;
    if (!k) throw new DiditNotConfiguredError("DiditApiKey");
    return k;
  };

  async function call(op: string, path: string, init: RequestInit): Promise<Response> {
    return fetchFn(`${BASE}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey(),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).then((res) => {
      if (!res.ok && res.status !== 404) throw new DiditHttpError(op, res.status);
      return res;
    });
  }

  async function create(
    workflowId: string | undefined,
    workflowName: string,
    input: CreateIndividualSessionInput | CreateBusinessSessionInput,
    expected: Obj | null,
  ): Promise<ProviderSession> {
    if (!workflowId) throw new DiditNotConfiguredError(workflowName);
    const res = await call("create session", "/v3/session/", {
      method: "POST",
      body: JSON.stringify({
        workflow_id: workflowId,
        // Groups this subject's sessions at Didit (duplicate detection) — an opaque id of ours.
        vendor_data: input.subjectRef,
        metadata: {
          tenant: input.correlation.tenantId,
          case: input.correlation.caseId,
          attempt: input.correlation.attemptId,
        },
        language: input.locale,
        ...(input.returnUrl ? { callback: input.returnUrl, callback_method: "both" } : {}),
        ...(expected && Object.keys(expected).length ? { expected_details: expected } : {}),
      }),
    });
    if (res.status === 404) throw new DiditHttpError("create session", 404);
    const b = (await res.json()) as { session_id?: string; url?: string };
    if (!b.session_id || !b.url) throw new Error("didit session response incomplete");
    return { sessionId: b.session_id, launchUrl: b.url };
  }

  async function decision(sessionId: string): Promise<ProviderUpdate> {
    const res = await call("decision", `/v3/session/${encodeURIComponent(sessionId)}/decision/`, {
      method: "GET",
    });
    if (res.status === 404) throw new DiditHttpError("decision", 404);
    const d = (await res.json()) as Obj;
    const now = new Date();
    const u = normalizeDidit(
      {
        sessionId,
        business: str(d.session_kind) === "business",
        status: str(d.status) ?? "",
        decision: d,
        // A fetched decision is the state as of now: older webhooks must not undo it.
        occurredAt: now,
      },
      now,
    );
    if (!u) throw new Error("didit decision carried an unknown status");
    return u;
  }

  return {
    key: "didit",

    createSession: (input) => create(creds().kycWorkflowId, "DiditKycWorkflowId", input, null),

    createBusinessSession: (input) =>
      create(creds().kybWorkflowId, "DiditKybWorkflowId", input, {
        ...(input.expected.legalName ? { company_name: input.expected.legalName } : {}),
        ...(input.expected.registryCountry
          ? { registry_country: input.expected.registryCountry }
          : {}),
        ...(input.expected.registrationNumber
          ? { registration_number: input.expected.registrationNumber }
          : {}),
      }),

    getDecision: decision,
    getBusinessDecision: decision,

    async deleteEvidence(input: DeleteEvidenceInput): Promise<"deleted" | "gone"> {
      const res = await call(
        "delete",
        `/v3/session/${encodeURIComponent(input.providerRef)}/delete/`,
        {
          method: "DELETE",
          body: JSON.stringify({
            retain_face_embeddings: false,
            deletion_instruction: input.erasure ? "privacy_erasure" : "operational_session_delete",
            instruction_id: input.instructionId,
          }),
        },
      );
      return res.status === 404 ? "gone" : "deleted";
    },

    verifyWebhook(headers, rawBody, now = new Date()): VerifiedWebhook | null {
      const secret = creds().webhookSecret;
      if (!secret) return null;
      let body: Obj | null;
      try {
        body = obj(JSON.parse(rawBody));
      } catch {
        return null;
      }
      if (!body) return null;
      const raw = headers["x-signature"];
      const v2 = headers["x-signature-v2"];
      const authentic =
        (!!raw && safeEqual(raw, diditRawSignature(secret, rawBody))) ||
        (!!v2 && safeEqual(v2, diditV2Signature(secret, body)));
      if (!authentic) return null;
      // The signed body's timestamp (refreshed by Didit on every retry) bounds replays.
      const ts =
        typeof body.timestamp === "number" ? body.timestamp : Number(headers["x-timestamp"]);
      if (!Number.isFinite(ts) || Math.abs(now.getTime() / 1000 - ts) > REPLAY_WINDOW_S)
        return null;

      const type = str(body.webhook_type) ?? "";
      const sessionId = str(body.session_id);
      const eventKey =
        str(body.event_id) ??
        `${sessionId ?? "-"}:${str(body.status) ?? "-"}:${type}:${String(body.created_at ?? ts)}`;
      if ((type !== "status.updated" && type !== "data.updated") || !sessionId)
        return { eventKey, update: null };
      const createdAt = typeof body.created_at === "number" ? body.created_at : ts;
      const update = normalizeDidit(
        {
          sessionId,
          business: str(body.session_kind) === "business",
          status: str(body.status) ?? "",
          decision: obj(body.decision),
          occurredAt: new Date(createdAt * 1000),
        },
        now,
      );
      return { eventKey, update };
    },
  };
}
