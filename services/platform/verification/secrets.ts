import { secret } from "encore.dev/config";

import { readAppSecret } from "../../lib/secrets";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> DiditApiKey
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

const diditApiKey = secret("DiditApiKey");
const diditWebhookSecret = secret("DiditWebhookSecret");
/** The Didit workflow (Console → Workflows) that runs the KYC checks; set per environment by a human. */
const diditKycWorkflowId = secret("DiditKycWorkflowId");
/** The Didit Business Verification (KYB) workflow; set per environment by a human. */
const diditKybWorkflowId = secret("DiditKybWorkflowId");

export const diditCredentials = () => ({
  apiKey: readAppSecret(diditApiKey),
  webhookSecret: readAppSecret(diditWebhookSecret),
  kycWorkflowId: readAppSecret(diditKycWorkflowId),
  kybWorkflowId: readAppSecret(diditKybWorkflowId),
});
