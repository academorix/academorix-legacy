/**
 * OCR / document processing contract, ADR 0024: document kinds and their fields, confidence bands,
 * MRZ cross-checks, the review rules and the job lifecycle. Pure; `services/academorix/insights/ocr` owns
 * storage, endpoints and the engine adapter.
 */
export * from "./contract";
export * from "./mrz";
export * from "./provider";
