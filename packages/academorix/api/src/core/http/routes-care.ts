import type { HttpRoutes } from "./routes";

/*
 * The care lane's slice of the method map: the medical card, profile and clinical writes
 * (services/care/medical, its own database), safeguarding cases and staff credentials (services/care/safety),
 * one resolution case (services/pay/commerce) and an athlete's attendance report (services/academorix/reports).
 * Spread into `HTTP_ROUTES` (routes.ts) — kept in its own file so parallel lanes don't edit the
 * same table. The wire cast is made honest by `routes-care.fit.ts` (typecheck) and the contract
 * scenarios (`contract-scenarios-care.ts`).
 *
 * The rules live server-side and are tested there (services/care/medical/src/__tests__/medical.test.ts,
 * services/care/safety/src/__tests__/safety.test.ts): every medical read is audited as `record.viewed` and reaches
 * the family's access log; a coach sees the card + emergency plan only inside the on-duty window
 * (pass the session's `eventId`); owner / admin never read safeguarding cases or clinical notes;
 * the raiser of a concern gets a receipt only. Clients keep medical reads out of the cache
 * (`gcTime: 0`, react/safety + react/medical) — nothing here caches either.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays; the generated params are mutable — same fields. */
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

export const CARE_ROUTES: HttpRoutes = {
  // --- medical (services/care/medical, own database, special category) -------------------------------
  medicalProfile: {
    service: "medical",
    endpoint: "GET /medical/profiles/:athleteId",
    impl: (c) => (athleteId, q) =>
      wire(
        c.enc.medical.medicalProfile(athleteId, {
          ...(q?.eventId ? { eventId: q.eventId } : {}),
          ...(q?.reason ? { reason: q.reason } : {}),
          ...(q?.reasonCode ? { reasonCode: q.reasonCode } : {}),
        }),
      ),
  },
  updateMedicalProfile: {
    service: "medical",
    endpoint: "PUT /medical/profiles/:athleteId",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.updateMedicalProfile(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.card ? { card: w(i.card) } : {}),
          immunisations: w(i.immunisations),
          emergencyPlan: i.emergencyPlan ? w(i.emergencyPlan) : null,
          clinicalNotes: i.clinicalNotes,
          expectedVersion: i.expectedVersion,
          ...(i.expectedCardVersion !== undefined
            ? { expectedCardVersion: i.expectedCardVersion }
            : {}),
          ...(i.reasonCode ? { reasonCode: i.reasonCode } : {}),
        }),
      ),
  },
  medicalCard: {
    service: "medical",
    endpoint: "GET /medical/cards/:athleteId",
    impl: (c) => (athleteId, q) =>
      wire(
        c.enc.medical.medicalCard(athleteId, {
          ...(q?.eventId ? { eventId: q.eventId } : {}),
          ...(q?.reason ? { reason: q.reason } : {}),
          ...(q?.reasonCode ? { reasonCode: q.reasonCode } : {}),
        }),
      ),
  },
  updateMedicalCard: {
    service: "medical",
    endpoint: "PUT /medical/cards/:athleteId",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.updateMedicalCard(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          allergies: w(i.allergies),
          conditions: w(i.conditions),
          medications: w(i.medications),
          emergencyContacts: w(i.emergencyContacts),
          bloodType: i.bloodType,
          expectedVersion: i.expectedVersion,
        }),
      ),
  },
  medicalCardPrompts: {
    service: "medical",
    endpoint: "GET /medical/card-prompts",
    impl: (c) => () => wire(c.enc.medical.medicalCardPrompts()),
  },
  postponeMedicalCardPrompt: {
    service: "medical",
    endpoint: "POST /medical/card-prompts/:athleteId/later",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.postponeMedicalCardPrompt(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  recordClearance: {
    service: "medical",
    endpoint: "POST /medical/clearances",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.recordClearance({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          kind: i.kind,
          outcome: i.outcome,
          restrictions: i.restrictions ?? null,
          issuedOn: i.issuedOn,
          expiresOn: i.expiresOn ?? null,
          reference: i.reference ?? null,
          injuryId: i.injuryId ?? null,
          ...(i.reasonCode ? { reasonCode: i.reasonCode } : {}),
        }),
      ),
  },
  recordInjury: {
    service: "medical",
    endpoint: "POST /medical/injuries",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.recordInjury({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          label: i.label,
          occurredOn: i.occurredOn,
          incidentId: i.incidentId ?? null,
          ...(i.reasonCode ? { reasonCode: i.reasonCode } : {}),
        }),
      ),
  },
  addInjuryEntry: {
    service: "medical",
    endpoint: "POST /medical/injuries/:injuryId/entries",
    impl: (c) => (i) =>
      wire(
        c.enc.medical.addInjuryEntry(i.injuryId, {
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          body: i.body,
          fileId: i.fileId ?? null,
          enteredOn: i.enteredOn,
          ...(i.reasonCode ? { reasonCode: i.reasonCode } : {}),
        }),
      ),
  },

  // --- safeguarding (services/care/safety — DSL rota + the readers they add; special category) -------
  raiseConcern: {
    service: "safety",
    endpoint: "POST /safety/concerns",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.raiseConcern({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          category: i.category,
          severity: i.severity,
          summary: i.summary,
          ...(i.evidenceFileIds?.length ? { evidenceFileIds: [...i.evidenceFileIds] } : {}),
        }),
      ),
  },
  safeguardingCases: {
    service: "safety",
    endpoint: "GET /safety/safeguarding/cases",
    impl: (c) => () => wire(c.enc.safety.safeguardingCases()),
  },
  safeguardingCase: {
    service: "safety",
    endpoint: "GET /safety/safeguarding/cases/:id",
    impl: (c) => (id) => wire(c.enc.safety.safeguardingCase(id)),
  },
  updateSafeguardingCase: {
    service: "safety",
    endpoint: "PATCH /safety/safeguarding/cases/:caseId",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.updateSafeguardingCase(i.caseId, {
          idempotencyKey: i.idempotencyKey,
          note: i.note,
          ...(i.status ? { status: i.status } : {}),
          ...(i.assignTo !== undefined ? { assignTo: i.assignTo } : {}),
          ...(i.addReader ? { addReader: i.addReader } : {}),
          ...(i.addEvidence?.length ? { addEvidence: [...i.addEvidence] } : {}),
        }),
      ),
  },
  caseEvidenceUrl: {
    service: "safety",
    endpoint: "GET /safety/safeguarding/cases/:caseId/evidence/:fileId",
    impl: (c) => (i) => wire(c.enc.safety.caseEvidenceUrl(i.caseId, i.fileId)),
  },

  // --- staff credentials (services/care/safety — only the last 4 of a reference is kept) -------------
  credentialBoard: {
    service: "safety",
    endpoint: "GET /safety/credentials",
    impl: (c) => () => wire(c.enc.safety.credentialBoard()),
  },
  saveCredential: {
    service: "safety",
    endpoint: "POST /safety/credentials",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.saveCredential({
          idempotencyKey: i.idempotencyKey,
          staffId: i.staffId,
          kind: i.kind,
          issuer: i.issuer,
          referenceLast4: i.referenceLast4,
          issuedOn: i.issuedOn,
          expiresOn: i.expiresOn,
        }),
      ),
  },

  // --- one resolution case (services/pay/commerce: payer without internal notes, or cases.manage) ---
  resolutionCase: {
    service: "commerce",
    endpoint: "GET /commerce/cases/:id",
    impl: (c) => (id) => wire(c.enc.commerce.resolutionCase(id)),
  },

  // --- an athlete's attendance report (services/academorix/reports, under the caller's grants) -------------
  athleteAttendance: {
    service: "reports",
    endpoint: "GET /reports/athletes/:athleteId/attendance",
    impl: (c) => (athleteId, q) =>
      wire(
        c.enc.reports.athleteAttendance(athleteId, {
          period: q.period,
          ...(q.from ? { from: q.from } : {}),
          ...(q.to ? { to: q.to } : {}),
          ...(q.branchScopeId ? { branchScopeId: q.branchScopeId } : {}),
          ...(q.sportKey ? { sportKey: q.sportKey } : {}),
          ...(q.teamId ? { teamId: q.teamId } : {}),
        }),
      ),
  },
};
