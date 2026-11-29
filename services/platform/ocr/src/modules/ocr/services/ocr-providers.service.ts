// Academorix file contract:
// Purpose: Chooses the extraction engine: reads the documents.ocr.textract residency flag from the flag store and the two Textract secrets, and builds an engine only when the flag is on and both secrets are set.
// Boundary: what ocr-providers.service declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import type { DocumentExtractionProvider } from "@academorix/domain";
import { secret } from "encore.dev/config";
import { config } from "~encore/clients";

import { readAppSecret } from "../../../../../../lib/secrets";
import { textractProvider } from "../drivers/textract.driver";

/*
 * The engine adapter (ADR 0024 decision 2): Amazon Textract in eu-west-1 (in-region, ADR 0007),
 * signed with an IAM user limited to AnalyzeID / AnalyzeExpense / AnalyzeDocument. Values are set
 * by a human; unset (and always under `encore test`) means no engine, and every job ends `failed`
 * with `not_configured`. Tests pass a fake.
 *
 * Textract runs in eu-west-1, outside the UAE, and the owner's rule is that personal data stays in
 * the UAE (a child's passport or Emirates ID is personal data). So the engine is also gated by the
 * platform flag `documents.ocr.textract` (off in every environment, not tenant-overridable), read
 * from the flag store: with it off, or the store unreadable, there is no engine and no provider call
 * is made even when both secrets are set. `submitJob` refuses up front with the same gate.
 */
const TEXTRACT_REGION = "eu-west-1";
const keyId = secret("OcrAwsAccessKeyId");
const keySecret = secret("OcrAwsSecretAccessKey");

export const NOT_CONFIGURED =
  "document scanning not configured: set OcrAwsAccessKeyId and OcrAwsSecretAccessKey (encore secret set)";

export const OCR_NOT_AVAILABLE =
  "Reading details from a file isn't available for your academy. Enter the details by hand.";

/** The platform flag `documents.ocr.textract`; false when the flag store can't be read. */
export async function textractAllowed(): Promise<boolean> {
  try {
    const f = await config.platformCapabilityFlag({ key: "documents.ocr.textract" });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

/** Pure choice (tested): an engine only when the flag is on AND both secrets are set. */
export function chooseOcrProvider(i: {
  allowed: boolean;
  accessKeyId: string | undefined | null;
  secretAccessKey: string | undefined | null;
}): DocumentExtractionProvider | null {
  if (!i.allowed || !i.accessKeyId || !i.secretAccessKey) return null;
  return textractProvider({
    region: TEXTRACT_REGION,
    accessKeyId: i.accessKeyId,
    secretAccessKey: i.secretAccessKey,
  });
}

export async function ocrProvider(): Promise<DocumentExtractionProvider | null> {
  const accessKeyId = readAppSecret(keyId);
  const secretAccessKey = readAppSecret(keySecret);
  // Ask the store only when the engine could run at all.
  if (!accessKeyId || !secretAccessKey) return null;
  return chooseOcrProvider({ allowed: await textractAllowed(), accessKeyId, secretAccessKey });
}
