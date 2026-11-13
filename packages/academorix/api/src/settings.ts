import type {
  Account,
  BusinessEntity,
  BusinessEntityId,
  BusinessEntityStatus,
  BusinessEntityType,
  BusinessType,
  DataRegionId,
  Id,
} from "@academorix/domain";

/*
 * Account settings (`platform/tenancy` account + business entities, and per-scope settings
 * values). ONE store behind the API: commerce resolves invoice issuers from the same
 * business entities the console's Settings → Organization page edits, so a VAT number
 * added there shows up on the next invoice.
 *
 * Reads are owner / admin only (the account and its legal entities are private to the
 * people who run the business); writes carry an idempotency key like every write.
 */

export type AcademyStatus = "active" | "setup" | "suspended";

/** An academy (tenant) under the caller's account, as the Organization page lists it. */
export interface AccountAcademy {
  id: Id<"tenant">;
  slug: string;
  name: string;
  businessType: BusinessType;
  /** Human label for `businessType` ("Multi-sport academy"). */
  businessTypeLabel: string;
  status: AcademyStatus;
  brandColor: string;
  /** The academy's home data region (ADR 0033); `dataRegion(id)` gives its name and flag. */
  dataRegion: DataRegionId;
}

/** Settings values for one settings page at one scope. */
export type SettingsValues = Record<string, string | number | boolean | readonly string[] | null>;

export interface BusinessEntityInput {
  legalName: string;
  country: string;
  type: BusinessEntityType;
  vatNumber: string | null;
  crNumber: string | null;
  address: string;
}

export type BusinessEntityPatch = Partial<
  Omit<BusinessEntity, "id" | "accountId" | "ibanMasked" | "documents" | "verificationStatus">
> & {
  /** Write-only; null clears it. */
  iban?: string | null;
  /** The whole document list: `entity_document` uploads (`fil_…`); omit to keep it. */
  documentIds?: string[];
};

export interface SettingsApi {
  /** `GET /account` — the account that owns the active academy. */
  account(): Promise<Account>;
  /** `PATCH /account` */
  renameAccount(input: { idempotencyKey: string; name: string }): Promise<Account>;
  /** `GET /account/entities` — every business entity, archived ones included. */
  businessEntities(): Promise<readonly BusinessEntity[]>;
  /** `POST /account/entities` */
  createBusinessEntity(
    input: { idempotencyKey: string } & BusinessEntityInput,
  ): Promise<BusinessEntity>;
  /** `PATCH /account/entities/:id` — also archives / restores through `status`. */
  updateBusinessEntity(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    patch: BusinessEntityPatch;
  }): Promise<BusinessEntity>;
  /**
   * `PUT /account/entities/:id/vat-status` — the owner's answer to "Is this business registered
   * for VAT?". `not_registered` ("Not registered yet") is a valid answer; `registered` needs a valid
   * tax number (omit to keep the stored one) and takes the day VAT applies from (default today).
   * Issued invoices never change.
   */
  setEntityVatStatus(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    status: "not_registered" | "registered";
    vatNumber?: string | null;
    effectiveFrom?: string | null;
  }): Promise<BusinessEntity>;
  /** `PUT /account/entities/:id/status` */
  setBusinessEntityStatus(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    status: BusinessEntityStatus;
  }): Promise<BusinessEntity>;
  /**
   * `PUT /account/entities/:id/verification` — send the entity for verification (KYB). Needs an
   * IBAN on file and complete tax details (`failed_precondition` names what is missing); a repeat
   * while pending is a no-op. Any later legal or bank edit resets it to unverified.
   */
  requestEntityVerification(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
  }): Promise<BusinessEntity>;
  /**
   * `GET /account/entities/:entityId/documents/:fileId` — a signed GET URL (5 min) for one of the
   * entity's legal documents, from any academy of the account (owners / admins).
   */
  entityDocumentUrl(input: {
    entityId: BusinessEntityId;
    fileId: Id<"file">;
  }): Promise<{ url: string; expiresAt: string }>;
  /** `GET /account/academies` */
  accountAcademies(): Promise<readonly AccountAcademy[]>;
  /** `GET /settings/:key` — `key` = `<scopeId|tenant>:<page>`. */
  scopeSettings(key: string): Promise<SettingsValues>;
  /** `PATCH /settings/:key` — merges `values` into the stored ones. */
  saveScopeSettings(input: {
    idempotencyKey: string;
    key: string;
    values: SettingsValues;
  }): Promise<SettingsValues>;
}
