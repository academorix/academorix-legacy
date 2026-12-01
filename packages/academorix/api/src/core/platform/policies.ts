/*
 * The academy's policy texts (row E10): terms, refund and privacy, each with a working Draft and
 * published Versions (who, when). Served by services/platform/identity/tenancy/src/modules/tenancy/actions/policies.action.ts; owners and admins
 * only (`settings.tenant.view` / `settings.tenant.edit`).
 */

export type PolicyKind = "terms" | "refund" | "privacy";

export const POLICY_KINDS: readonly PolicyKind[] = ["terms", "refund", "privacy"];

/** `blank`: typed by the academy. `starter`: began from the platform's starter text. */
export type PolicyOrigin = "blank" | "starter";

export interface PolicyDraft {
  body: string;
  origin: PolicyOrigin;
  updatedAt: string;
  updatedByName: string;
}

export interface PolicyVersion {
  version: number;
  body: string;
  origin: PolicyOrigin;
  publishedAt: string;
  publishedByName: string;
}

export interface PolicyDocument {
  kind: PolicyKind;
  /** Unpublished working text; null = no changes waiting. */
  draft: PolicyDraft | null;
  /** The latest published version; null = never published. */
  published: PolicyVersion | null;
}

export interface Policies {
  /** The platform allows starter texts (counsel has approved them). */
  starterAvailable: boolean;
  policies: PolicyDocument[];
}

export interface PoliciesApi {
  /** `GET /policies` — every kind's draft and latest published version. */
  policies(): Promise<Policies>;
  /** `GET /policies/:kind/versions` — published versions, newest first. */
  policyVersions(kind: PolicyKind): Promise<PolicyVersion[]>;
  /** `PUT /policies/:kind/draft` — save the working text. */
  savePolicyDraft(input: {
    idempotencyKey: string;
    kind: PolicyKind;
    body: string;
  }): Promise<PolicyDraft>;
  /** `DELETE /policies/:kind/draft` — drop the working text; the published one stays. */
  discardPolicyDraft(input: { idempotencyKey: string; kind: PolicyKind }): Promise<void>;
  /** `POST /policies/:kind/starter` — replace the draft with the starter text (platform flag on). */
  startPolicyFromStarter(input: { idempotencyKey: string; kind: PolicyKind }): Promise<PolicyDraft>;
  /** `POST /policies/:kind/publish` — publish the draft as the next version. */
  publishPolicy(input: { idempotencyKey: string; kind: PolicyKind }): Promise<PolicyVersion>;
}
