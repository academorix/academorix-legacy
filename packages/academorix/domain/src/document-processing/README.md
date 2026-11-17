# Document processing

The OCR contract (ADR 0024): document kinds and their fields, confidence bands, the job lifecycle
and review rules (`contract.ts`), the adapter interface that returns Academorix field keys and never
an engine's raw payload (`provider.ts`), and the ICAO 9303 machine-readable-zone parser and cross-
checks for passports, visas and ID cards (`mrz.ts`). `services/platform/ocr` owns storage, endpoints
and the engine adapters.
