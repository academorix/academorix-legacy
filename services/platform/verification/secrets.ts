import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> DiditApiKey
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

const diditApiKey = secret("DiditApiKey");
const diditWebhookSecret = secret("DiditWebhookSecret");
/** The Didit workflow (Console → Workflows) that runs the KYC checks; set per environment by a human. */
const diditKycWorkflowId = secret("DiditKycWorkflowId");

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
});
