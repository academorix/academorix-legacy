import type { DocumentExtractionProvider } from "@academorix/domain";

/*
 * The engine adapter (ADR 0024 decision 2). Amazon Textract over SigV4 is the next slice of row
 * 12.13, with `secret("OcrAwsAccessKeyId")` / `secret("OcrAwsSecretAccessKey")`; until then no
 * engine is configured and every job ends `failed` with `not_configured`. Tests pass a fake.
 */
// shortcut: no adapter yet, every job fails not_configured; upgrade when the Textract slice lands.
export const ocrProvider = (): DocumentExtractionProvider | null => null;
