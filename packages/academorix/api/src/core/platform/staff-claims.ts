/*
 * Staff claims from the staff app (ACA-1507): training hours against a staff credential
 * (services/care/safety, flag `safety.trainingHours`) and mileage claims (services/money/finance,
 * flag `finance.mileageClaims`, behind the `expenses` module). Both off everywhere; their screens
 * wait for a board (design first). Tenant, scope and the person are never parameters: the holder
 * of a credential and the claimant are the session's. Money is integer minor units: a mileage
 * amount is the server's (distance x the academy's rate a km), never sent by a client. A credential
 * shows the last 4 of its reference only.
 */

import type { Idempotent } from "../idempotency";

export interface TrainingProgress {
  minutesLogged: number;
  minutesRequired: number | null;
  minutesToGo: number;
  state: "no_target" | "to_go" | "done";
}

export interface TrainingCredential {
  credentialId: string;
  staffId: string;
  staffName: string;
  kind: string;
  label: string;
  issuer: string;
  referenceLast4: string | null;
  issuedOn: string;
  expiresOn: string;
  status: "valid" | "expiring" | "expired" | "missing" | "unverified";
  /** The newest credential of its kind for the person: hours count only toward it. */
  current: boolean;
  progress: TrainingProgress;
}

export interface TrainingEntry {
  id: string;
  credentialId: string;
  minutes: number;
  title: string;
  doneOn: string;
  certificateFileId: string | null;
  loggedBy: string | null;
  createdAt: string;
}

export interface CredentialTraining {
  credential: TrainingCredential;
  entries: TrainingEntry[];
  canLog: boolean;
  canSetTarget: boolean;
}

export interface StaffTrainingApi {
  /** `GET /safety/my-training` — the caller's own current credentials with hours this cycle. */
  myTraining(): Promise<{ credentials: TrainingCredential[] }>;
  /** `GET /safety/training-hours` — every staff member's (safety.manage). */
  trainingHoursBoard(): Promise<{
    rows: TrainingCredential[];
    counts: { done: number; toGo: number; noTarget: number };
  }>;
  /** `GET /safety/credentials/:credentialId/training` — its holder or safety.manage. */
  credentialTraining(q: { credentialId: string }): Promise<CredentialTraining>;
  /** `POST /safety/credentials/:credentialId/training` — log minutes toward it. */
  logTraining(
    input: Idempotent & {
      credentialId: string;
      minutes: number;
      title: string;
      doneOn: string;
      certificateFileId?: string | null;
    },
  ): Promise<CredentialTraining>;
  /** `PUT /safety/credentials/:credentialId/training-target` — minutes needed (safety.manage). */
  setTrainingTarget(
    input: Idempotent & {
      credentialId: string;
      minutesRequired: number | null;
    },
  ): Promise<CredentialTraining>;
}

export interface MileagePolicy {
  open: boolean;
  ratePerKmMinor: number;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  distanceMinM: number;
  distanceMaxM: number;
  rateMaxMinor: number;
  canManage: boolean;
}

export interface MileageClaim {
  expenseId: string;
  fromLabel: string;
  toLabel: string;
  fromVenueId: string | null;
  toVenueId: string | null;
  /** One way, whole metres. */
  distanceM: number;
  returnTrip: boolean;
  ratePerKmMinor: number;
  amountMinor: number;
  createdAt: string;
}

export interface MileagePlace {
  label: string;
  venueId?: string | null;
}

export interface MileageApi {
  /** `GET /finance/mileage` — the academy's rate a km and whether claims are open. */
  mileagePolicy(): Promise<MileagePolicy>;
  /** `PUT /finance/mileage` — the rate (whole minor units a km) and the category (expenses.manage). */
  setMileagePolicy(
    input: Idempotent & {
      ratePerKmMinor: number;
      categoryId: string | null;
    },
  ): Promise<MileagePolicy>;
  /** `POST /finance/mileage/claims` — claim a journey; the amount is the server's. */
  submitMileageClaim(
    input: Idempotent & {
      branchScopeId: string;
      staffId?: string | null;
      from: MileagePlace;
      to: MileagePlace;
      distanceM: number;
      returnTrip: boolean;
      incurredOn: string;
      purpose: string;
    },
  ): Promise<{ expenseId: string; mileage: MileageClaim }>;
  /** `GET /finance/mileage/claims/:expenseId` — the claimant, or expenses.view in its branch. */
  mileageClaim(q: { expenseId: string }): Promise<MileageClaim>;
}
