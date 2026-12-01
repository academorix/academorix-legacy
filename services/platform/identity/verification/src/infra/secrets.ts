// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const diditApiKey = secret("DiditApiKey");

export const diditWebhookSecret = secret("DiditWebhookSecret");

/** The Didit workflow (Console → Workflows) that runs the KYC checks; set per environment by a human. */
export const diditKycWorkflowId = secret("DiditKycWorkflowId");

/** The Didit Business Verification (KYB) workflow; set per environment by a human. */
export const diditKybWorkflowId = secret("DiditKybWorkflowId");
