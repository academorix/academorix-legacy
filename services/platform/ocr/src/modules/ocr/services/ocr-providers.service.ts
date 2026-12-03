// Academorix file contract:
// Purpose: Chooses the extraction engine: reads the documents.ocr.textract residency flag from the flag store and the two Textract secrets, and builds an engine only when the flag is on and both secrets are set; on a self-host also only where the configured self-host region offers Textract (else off with a clear status).
// Boundary: what ocr-providers.service declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import type { DocumentExtractionProvider } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { config } from "~encore/clients";

import { activeSelfHostRegion, runningSelfHosted } from "#lib/aws-runtime-credentials";
import { readAppSecret } from "#lib/secrets";
import { textractProvider } from "../drivers/textract.driver";
import {
  ocrNotConfiguredReason,
  textractEngineAllowed,
  textractOfferedIn,
  textractRegionFor,
  type OcrSelfhostRegion,
} from "../functions/ocr-engine-gate.function";
import {
  ocrAwsAccessKeyId as keyId,
  ocrAwsSecretAccessKey as keySecret,
} from "../../../infra/secrets";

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
 *
 * On a self-host (ACA-3137 x7, ocr-engine-gate.function.ts) the engine is off with a clear status
 * unless the ACTIVE self-host region (ACA-3982 r3, `activeSelfHostRegion`) offers Textract AND the
 * flag is on; where the region does
 * not offer it, no flag is asked and no secret is even read. The engine then calls that region only.
 */
export { NOT_CONFIGURED } from "../functions/ocr-engine-gate.function";

const runtimeEnv = () => process.env as Record<string, string | undefined>;

/** Whether this process runs self-hosted (the marker `ACADEMORIX_SELFHOST=1` or the env name). */
export const ocrSelfHosted = () => runningSelfHosted(runtimeEnv(), appMeta().environment.name);

/**
 * The ACTIVE self-host region (ACA-3982 wave r3: the region model's `activeCloudRegion` from the host's
 * `ACADEMORIX_SELFHOST_REGION`, `AWS_REGION` only as a check that must agree); null off a self-host and
 * on one whose region is unset, unknown or disagreeing (fail closed: no engine).
 */
const ocrSelfHostRegion = (): OcrSelfhostRegion | null =>
  activeSelfHostRegion(runtimeEnv(), appMeta().environment.name);

/** Whether the engine could run here at all before the flag: off a self-host, or a Textract region. */
const engineRegionOk = () => !ocrSelfHosted() || textractOfferedIn(ocrSelfHostRegion());

/** The operator-facing reason no engine was built here (names only). */
export async function ocrNotConfigured(): Promise<string> {
  const selfHosted = ocrSelfHosted();
  const region = ocrSelfHostRegion();
  const allowed = selfHosted && textractOfferedIn(region) ? await textractAllowed() : false;
  return ocrNotConfiguredReason(selfHosted, { region, allowed });
}

export const OCR_NOT_AVAILABLE =
  "Reading details from a file isn't available for your academy. Enter the details by hand.";

/**
 * The platform flag `documents.ocr.textract`; false when the flag store can't be read, or on a
 * self-host whose configured region does not offer Textract.
 */
export async function textractAllowed(): Promise<boolean> {
  if (!engineRegionOk()) return false;
  try {
    const f = await config.platformCapabilityFlag({ key: "documents.ocr.textract" });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

/**
 * Pure choice (tested): an engine only when the flag is on AND both secrets are set; on a self-host
 * also a configured region that offers Textract, which is then the region the engine calls.
 */
export function chooseOcrProvider(i: {
  allowed: boolean;
  accessKeyId: string | undefined | null;
  secretAccessKey: string | undefined | null;
  selfHosted?: boolean;
  region?: OcrSelfhostRegion | null;
}): DocumentExtractionProvider | null {
  const selfHosted = i.selfHosted ?? false;
  if (!textractEngineAllowed({ ...i, selfHosted })) return null;
  return textractProvider({
    region: textractRegionFor(selfHosted, i.region ?? null),
    accessKeyId: i.accessKeyId!,
    secretAccessKey: i.secretAccessKey!,
  });
}

export async function ocrProvider(): Promise<DocumentExtractionProvider | null> {
  if (!engineRegionOk()) return null;
  const accessKeyId = readAppSecret(keyId);
  const secretAccessKey = readAppSecret(keySecret);
  // Ask the store only when the engine could run at all.
  if (!accessKeyId || !secretAccessKey) return null;
  return chooseOcrProvider({
    allowed: await textractAllowed(),
    accessKeyId,
    secretAccessKey,
    selfHosted: ocrSelfHosted(),
    region: ocrSelfHostRegion(),
  });
}
