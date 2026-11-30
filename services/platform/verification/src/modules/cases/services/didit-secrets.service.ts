// Academorix file contract:
// Purpose: Declares the four Didit secret names and reads them only through readAppSecret(), never holding a value.
// Boundary: what didit-secrets.service declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { readAppSecret } from "#lib/secrets";
import {
  diditApiKey,
  diditKybWorkflowId,
  diditKycWorkflowId,
  diditWebhookSecret,
} from "../../../infra/secrets";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> DiditApiKey
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

export const diditCredentials = () => ({
  apiKey: readAppSecret(diditApiKey),
  webhookSecret: readAppSecret(diditWebhookSecret),
  kycWorkflowId: readAppSecret(diditKycWorkflowId),
  kybWorkflowId: readAppSecret(diditKybWorkflowId),
});
