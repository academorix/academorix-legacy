# Video analysis

The shared contract for video analysis (ADR 0041): the result schema version 1 that the worker hands
back and the Python worker mirrors field for field (`result-schema.ts`), the shared status, stage
and retention words (`wire.ts`), per-sport thresholds (`sport-video.ts`), plan versus actual
positions, highlight reels, opening a moment in Coach Studio, skills challenges counted from a phone
clip, and trial-day assessment. Only consented, confirmed people are named or shown; the service
resolves who may see which name. `fixtures/` holds the shared fake result.
