import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> DiditApiKey
 * Never in a file, test, fixture, log or chat. Tests run with none set (and use a fake provider).
 */

/** Didit application API key (Business Console → API & Webhooks); scopes write:sessions + delete:sessions. */
const diditApiKey = secret("DiditApiKey");
/** The webhook destination's `secret_shared_key`; unset = every webhook answers 401. */
const diditWebhookSecret = secret("DiditWebhookSecret");
/** The Didit KYC workflow (Console → Workflows) that runs document + liveness + face match. */
const diditKycWorkflowId = secret("DiditKycWorkflowId");
/** The Didit KYB workflow that runs the registry check + key people (AML off). */
const diditKybWorkflowId = secret("DiditKybWorkflowId");

function read(f: () => string): string | undefined {
  try {
    return f() || undefined;
  } catch {
    return undefined;
  }
}

export const diditCredentials = () => ({
  apiKey: read(diditApiKey),
  webhookSecret: read(diditWebhookSecret),
  kycWorkflowId: read(diditKycWorkflowId),
  kybWorkflowId: read(diditKybWorkflowId),
});
