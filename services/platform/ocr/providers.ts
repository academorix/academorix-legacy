import type { DocumentExtractionProvider } from "@academorix/domain";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../lib/secrets";
import { textractProvider } from "./textract";

/*
 * The engine adapter (ADR 0024 decision 2): Amazon Textract, eu-west-1, with an IAM user limited to
 * textract:AnalyzeID / AnalyzeExpense / AnalyzeDocument. Values set by a human per environment
 * (`encore secret set`). Unset (and always under `encore test`) means no engine: every job ends
 * `failed` with `not_configured`. Tests pass a fake or `textractProvider` with a stub fetch.
 */
const keyId = secret("OcrAwsAccessKeyId");
const keySecret = secret("OcrAwsSecretAccessKey");

export function ocrProvider(): DocumentExtractionProvider | null {
  const accessKeyId = readAppSecret(keyId);
  const secretAccessKey = readAppSecret(keySecret);
  if (!accessKeyId || !secretAccessKey) return null;
  return textractProvider({ accessKeyId, secretAccessKey });
}
