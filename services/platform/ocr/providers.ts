import type { DocumentExtractionProvider } from "@academorix/domain";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../lib/secrets";
import { textractProvider } from "./textract";

/*
 * The engine adapter (ADR 0024 decision 2): Amazon Textract in eu-west-1 (in-region, ADR 0007),
 * signed with an IAM user limited to AnalyzeID / AnalyzeExpense / AnalyzeDocument. Values are set
 * by a human; unset (and always under `encore test`) means no engine, and every job ends `failed`
 * with `not_configured`. Tests pass a fake.
 */
const TEXTRACT_REGION = "eu-west-1";
const keyId = secret("OcrAwsAccessKeyId");
const keySecret = secret("OcrAwsSecretAccessKey");

export const NOT_CONFIGURED =
  "document scanning not configured: set OcrAwsAccessKeyId and OcrAwsSecretAccessKey (encore secret set)";

export function ocrProvider(): DocumentExtractionProvider | null {
  const accessKeyId = readAppSecret(keyId);
  const secretAccessKey = readAppSecret(keySecret);
  if (!accessKeyId || !secretAccessKey) return null;
  return textractProvider({ region: TEXTRACT_REGION, accessKeyId, secretAccessKey });
}
