import type { ExtractedField, OcrDocumentKind } from "./contract";

/** What an engine adapter returns: Academorix field keys only, never the engine's raw payload. */
export interface ProviderExtraction {
  fields: ExtractedField[];
  /** Raw MRZ lines when the engine found a machine-readable zone; `processExtraction` checks them. */
  mrzLines?: string[];
}

/** Amazon Textract first (ADR 0024); a deterministic fake backs tests. */
export interface DocumentExtractionProvider {
  readonly key: string;
  supports(kind: OcrDocumentKind): boolean;
  extract(input: {
    kind: OcrDocumentKind;
    bytes: Uint8Array;
    contentType: string;
  }): Promise<ProviderExtraction>;
}
