/*
 * Spec 044 — the member's own sign-in factors and the active academy's requirement
 * (`GET /identity/me/security`, services/platform/identity/security.ts). Enrolment itself goes through
 * `@academorix/identity` (Better Auth); this is the status both apps' security step and
 * "Sign-in & security" pages read.
 */

export interface MySecurity {
  passkeys: number;
  /** Two-step verification (TOTP) is on. */
  totp: boolean;
  /** Unused backup codes; null when two-step is off. */
  backupCodesRemaining: number | null;
  /** required: the active academy's Security Policy covers a role the member holds there. */
  requirement: "none" | "recommended" | "required";
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /** required and the grace period is over. */
  enrolmentDue: boolean;
  /** Factors that satisfy the requirement. */
  accepted: ("totp" | "passkey")[];
}

/** One of the member's own sign-ins (BL 12.10). */
export interface SignInEvent {
  /** ISO time of the sign-in. */
  at: string;
  /** Coarse labels only ("Chrome", "macOS"); never a user agent or IP. */
  browser: string | null;
  os: string | null;
  /** First time this device signed in to the account. */
  newDevice: boolean;
}

export interface SignInHistoryPage {
  items: SignInEvent[];
  nextCursor: string | null;
}

/** A sign-in by one of the active academy's members (row 12.33). */
export interface AcademySignIn extends SignInEvent {
  /** The member (`usr_…`) and their display name. */
  userId: string;
  name: string;
}

export interface AcademySignInsPage {
  items: AcademySignIn[];
  nextCursor: string | null;
}

/** An external AI assistant the member connected to the billing MCP tools (ACA-518). */
export interface AssistantConnection {
  /** `acx_…` */
  id: string;
  /** The name the assistant registered with ("Claude"); self-declared by the assistant. */
  clientName: string;
  /** Always `billing`: the five billing tools, as the member. */
  scope: string;
  connectedAt: string;
  lastUsedAt: string | null;
}

export interface AssistantConnectionList {
  connections: AssistantConnection[];
  /** The active academy lets families connect assistants (`security.assistants.connect`). */
  allowed: boolean;
  /** The connector address to paste into the assistant (`…/assistant/mcp`). */
  mcpUrl: string;
}

/** What the consent page shows for a parked authorize request. */
export interface AssistantConsent {
  clientName: string;
  /** The host the browser returns to — shown so the member can check who is asking. */
  redirectHost: string;
  academyName: string;
  allowed: boolean;
  scope: string;
}

export interface SecurityApi {
  /** `GET /identity/me/security` — the caller's factors and the active academy's requirement. */
  mySecurity(): Promise<MySecurity>;
  /** `GET /identity/me/security/history` — the caller's recent sign-ins, newest first. */
  mySignInHistory(q?: { cursor?: string; limit?: number }): Promise<SignInHistoryPage>;
  /** `GET /identity/security/sign-ins` — the academy's members' sign-ins (`audit.view`). */
  academySignIns(q?: { cursor?: string; limit?: number }): Promise<AcademySignInsPage>;
  /** `GET /identity/assistant-connections` — the member's connected assistants here. */
  assistantConnections(): Promise<AssistantConnectionList>;
  /** `PUT /identity/assistant-connections/:id/revoke` — stop one at once. */
  revokeAssistantConnection(input: { id: string }): Promise<{ revoked: boolean }>;
  /** `GET /identity/assistant-connect/:request` — the consent page's facts. */
  assistantConsent(input: { request: string }): Promise<AssistantConsent>;
  /** `POST /identity/assistant-connect/:request/decide` — where to send the browser next. */
  decideAssistantConsent(input: {
    request: string;
    approve: boolean;
  }): Promise<{ redirectTo: string }>;
}
