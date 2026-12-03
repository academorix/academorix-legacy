// Academorix file contract:
// Purpose: the pure gate of the document-scanning engine (ADR 0024): whether Amazon Textract may run here, in which region, and the operator-facing reason when it may not; on a self-host it stays off with a clear status unless the configured self-host region offers Textract AND the flag is on (and the engine has its credentials).
// Boundary: pure (no Encore import, no secret read, no network); names and reasons only, never a value.
// Runtime: node (encore service ocr; plain unit tests)
// Governing contract: apps/academorix/docs/src/internal/adr/0024-ocr-document-processing.md, infra/selfhost/RUNBOOK-PROD.md

/*
 * Off a self-host the engine runs in eu-west-1 behind the platform flag `documents.ocr.textract`
 * (off everywhere, the owner's residency rule). On a self-host (production-selfhost /
 * staging-selfhost; ACA-3137 x7, CTO 3 Dec) the host may call AWS only in its configured self-host
 * region, so the engine could run only where that region offers Textract, and only with the flag on.
 * None of the accepted self-host regions offers it (Textract endpoint list,
 * docs.aws.amazon.com/general/latest/gr/textract.html, checked 3 Dec 2026). eu-west-3 does, but it is
 * refused everywhere until a new owner signature (ACA-3982 wave r6), so it is no self-host region here.
 * It would stay off anyway: the engine signs with a key pair, the self-host boundary forbids IAM user
 * keys, and the host role gets no Textract grant. Every job then ends `failed` with `not_configured`
 * and a status line that names the reason; people enter the details by hand.
 */

/** Where the engine runs off a self-host (ADR 0024 decision 2; behind the flag). */
export const TEXTRACT_REGION = "eu-west-1";

/** The self-host regions (service-kit `SelfhostRegion`; written out, Encore-safe). */
export type OcrSelfhostRegion = "me-central-1" | "me-south-1" | "eu-south-1";

/**
 * The self-host regions that offer Amazon Textract (checked 3 Dec 2026): none. ACA-3982 wave r6: the
 * one that did (eu-west-3) is refused everywhere until a new owner signature, so the list is empty
 * and the engine stays off on every self-host (fail closed).
 */
export const TEXTRACT_SELFHOST_REGIONS: readonly OcrSelfhostRegion[] = [];

/** Whether the configured self-host region offers Textract (null = no configured region = no). */
export const textractOfferedIn = (region: OcrSelfhostRegion | null): boolean =>
  region !== null && (TEXTRACT_SELFHOST_REGIONS as readonly string[]).includes(region);

export const NOT_CONFIGURED =
  "document scanning not configured: set OcrAwsAccessKeyId and OcrAwsSecretAccessKey (encore secret set)";

/** The self-host status prefix (operator log line; names only). */
export const OCR_OFF_ON_SELFHOST = "document scanning is off on this self-host";

/** What the gate sees. `region` is the configured self-host region (null when unset or off a self-host). */
export interface OcrGateInput {
  allowed: boolean;
  selfHosted: boolean;
  region?: OcrSelfhostRegion | null;
  accessKeyId: string | undefined | null;
  secretAccessKey: string | undefined | null;
}

/**
 * Whether the engine may be built: the flag AND both secrets; on a self-host also a configured
 * self-host region that offers Textract.
 */
export function textractEngineAllowed(i: OcrGateInput): boolean {
  if (i.selfHosted && !textractOfferedIn(i.region ?? null)) return false;
  return i.allowed && !!i.accessKeyId && !!i.secretAccessKey;
}

/** The region the engine calls: the configured self-host region on a self-host, else eu-west-1. */
export function textractRegionFor(selfHosted: boolean, region: OcrSelfhostRegion | null): string {
  return selfHosted && region ? region : TEXTRACT_REGION;
}

/** Why no engine was built (the extraction job's warn line), names only. */
export function ocrNotConfiguredReason(
  selfHosted: boolean,
  g: { region?: OcrSelfhostRegion | null; allowed?: boolean } = {},
): string {
  if (!selfHosted) return NOT_CONFIGURED;
  const region = g.region ?? null;
  if (region === null)
    return `${OCR_OFF_ON_SELFHOST}: no active self-host region (ACADEMORIX_SELFHOST_REGION unset, unknown or not agreeing with AWS_REGION)`;
  if (!textractOfferedIn(region))
    return `${OCR_OFF_ON_SELFHOST}: Amazon Textract is not offered in the configured self-host region (${region})`;
  if (!g.allowed) return `${OCR_OFF_ON_SELFHOST}: the flag documents.ocr.textract is off`;
  return `${OCR_OFF_ON_SELFHOST}: the host signs with no IAM user key and has no Textract grant`;
}
