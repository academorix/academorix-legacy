import { Topic } from "encore.dev/pubsub";

/*
 * Account deletion topics. App Store guideline 5.1.1(v): users can delete their own account.
 * The endpoint sets deletion_requested_at, revokes sessions, and publishes account-deletion-requested.
 * The hourly erase-deleted-accounts cron erases the account 28 days after the request, so every
 * copy is gone within the 30 days promised (account-erase-job.ts).
 */

/**
 * `identity.account-deletion-requested` v1 — a user requested account deletion.
 * The sign-in check refuses a user with deletion_requested_at set.
 */
export interface AccountDeletionRequestedV1 {
  version: 1;
  userId: string;
  requestedAt: string;
}

export const accountDeletionRequested = new Topic<AccountDeletionRequestedV1>(
  "account-deletion-requested",
  {
    deliveryGuarantee: "at-least-once",
  },
);

/**
 * `identity.account-erased` v1 — the cron erased a deleted account's PII.
 * The user row lives on (attendance, invoices, audit logs reference it), but the
 * name, email and image are anonymised (identity holds no phone number).
 */
export interface AccountErasedV1 {
  version: 1;
  userId: string;
}

export const accountErased = new Topic<AccountErasedV1>("account-erased", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `identity.email-verified` v1 — an invitee proved their address; one message per academy whose
 * `pending` membership just became active. People then grants the guardian access it held back.
 */
export interface EmailVerifiedV1 {
  version: 1;
  dedupeKey: string;
  userId: string;
  tenantId: string;
  occurredAt: string;
}

export const emailVerified = new Topic<EmailVerifiedV1>("email-verified", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `identity.account-data-export-requested` v1 — a member asked for a copy of their data
 * (spec 057 V.30). identity's own job builds the file and emails the signed link; ids only.
 */
export interface AccountDataExportRequestedV1 {
  version: 1;
  exportId: string;
  userId: string;
  /** How long the emailed link works (the platform's `privacy.dataExport.linkHours`). */
  linkHours: number;
  requestedAt: string;
}

export const accountDataExportRequested = new Topic<AccountDataExportRequestedV1>(
  "account-data-export-requested",
  { deliveryGuarantee: "at-least-once" },
);
