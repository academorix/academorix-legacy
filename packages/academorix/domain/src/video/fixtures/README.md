# Video fixtures

The shared fake video-analysis results. `result-v1.json` and `skill-result-v1.json` are the source,
and `result-v1.ts` is written from the first by `mirror.mjs`. `result-schema.test.ts` fails if the
two drift. The worker's own pipeline (`workers/video-analysis`) produces `result-v1.json`, and the
local fake runner in `services/coaching/video-analysis` returns the TypeScript copy, so a change here
is a change on both sides of the contract. No real person and no real footage.
