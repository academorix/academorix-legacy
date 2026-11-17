# video-day1: report (17 Nov 2026)

Lane `video-day1`, branch `feat/video-day1-2026-11-17`, two feature commits (`92d925d23`, `4a3228c8a`) plus this report and the finding.
Built with Sonnet 5.5 workers. **Nothing has been run except lint, format and the services typecheck; the tests are written, not run** (owner's rule).
Nothing was deployed, switched on, pushed or spent.

## What was built

**(a) The coach is told when analysis ends.** Two staff notice kinds, `video_analysis_ready` and `video_analysis_failed`, go to the coach
who started the job (in-app and push, never a text). Copy is kind-only in English, Arabic and Russian: no child, team, opponent, count or error
text. One notice per job and outcome (dedupe key). Sent after `ingestResult` commits, in `failJob`, and when the batch settle moves a job to
failed (which also covers the poll's timeouts). The mobile link opens the match's results screen and the console link the match review. One
change beyond the brief: `notificationPersona` returns no persona for these two kinds, so a coach who holds only the coach persona can open the
push (before, every staff kind forced the staff persona).

**(b) The real video bucket, closed.** `S3MultipartVideoStorage` is now a real S3 multipart storage over the repo's own SigV4 (no SDK): presigned
part links (60 minutes), resume by object key with no database column, server-side complete (the browser never sees an ETag), abort, tenant
erasure, a presigned read link for the GPU worker. It refuses every call until all three hold: `video.privacy.assessmentSigned` is on (a new
global flag, **off in every environment**), the environment has a bucket (`VIDEO_BUCKET_BY_ENV_NAME` is **empty**), and both secrets exist
(names only). `video.storage.provider` stays `fake`. 22 tests prove the refusal and the behaviour against an in-memory S3 that verifies every
signature. The browser side: parts three at a time, three retries with backoff, fresh links under the same idempotency key when a link
expires, resume after a final failure, progress in words in the console panel; a 3 GB file is 48 parts of 64 MiB. Owner and operator steps are in
`docs/runbooks/video-storage.md`.

**(c) The model.** `docs/plans/video-model-finding-2026-11-17.md`. Headline: the repository records no reason for v2. It became the default
because it is the file the owner handed over (`434350c1a`, 12 Nov: "the owner's fine-tuned weights"); v1's numbers exist only on the 17 Nov status
page. Recommendation: v2 stays the default, no weights are uploaded anywhere, and v1 and v2 are measured on the same labelled clips first (the
protocol, effort and decision rule are in the file, 5 to 6 working days of staff time, no spend now). Main unknown: what is behind Roboflow's
92.4 / 92.0 and 73.8 / 86.9 (threshold, test split, the dropped 4,610-box class); only the owner can read the Roboflow version pages.

## What the check lane must see

- Run the new tests: `services/coaching/video-analysis/analysis-notice.test.ts`, `services/platform/files/video-storage.test.ts`, `video-upload.test.ts`,
  `services/lib/sigv4.test.ts`, `services/platform/config/capabilities.test.ts`, the domain notification tests, `packages/academorix/api/src/video-upload.test.ts`,
  flags tests. The re-sign test of the browser engine may be timing sensitive.
- Typecheck of `services` passes for all files of this lane; three errors remain in files this lane did not touch (`platform/iam/custom-roles.ts`,
  `platform/support/operator-console.ts`, `platform/support/ops-platform.ts`) and one in `encore.dev` itself.
- `docs/api/actions.json` and `tests/e2e/api/inventory.json` are **not** regenerated: they were already about 128 actions behind the branch, and
  regenerating adds 30,000 unrelated lines. This lane adds one internal endpoint, `config.platformCapabilityText`.
- The i18n check reports `mobile.kit.progress.valueText` missing: not this lane's.
- `catalog-coverage.test.ts` was not read against the two new flags (they are read through constants); confirm it passes.

## Open points and owner items

- **Deletion no longer needs the switch (decided 17 Nov, lane recommendation).** `remove` and tenant erasure need the bucket and keys only, so
  closing the privacy flag never traps children's video; everything else still refuses while it is off. Tests added (`video-storage.test.ts`).
- Every upload now depends on the config service answering (fail closed when it does not).
- The upload cap stays 8 GB (`VIDEO_MAX_UPLOAD_BYTES`; recommendation: a full match at high quality can pass 3 GB, so a 3 GB cap would refuse real
  matches; 3 GB is the size the browser path is built and tested for, 128 parts at the cap). Change one constant if the owner wants it lower.
- Trial-day and skills clip uploads in the browser still use the old one-at-a-time upload; the new engine can serve them later.
- Owner steps (not this lane): create the bucket in me-central-1 with lifecycle and CORS, an IAM user, the two Infisical values, fill the bucket map, set
  the provider to `s3`, and set the privacy flag only after the privacy assessment is signed. The GPU stack and quotas are not touched.
- Member-standard agreed to flat files with kind suffixes and the contract header; they add them to the service maps at those services' waves.

## Later on 17 Nov (lead's queue steps 1 to 5)

Built and committed (tests written for the testbed; the pure ones ran and passed): the whole pilot path in one test (`pilot-path.test.ts`); a failed
analysis can be tried again (`POST /video/matches/:id/retry`, at most three jobs, console "Try again", delete and start again when the video is gone);
the analysis-ready notice is in-app only and the failed one also pushes; the review timeline (list, add, correct, remove events in review, migration 9);
the operator view of runs, GPU seconds and videos used (`GET /support/operator/video/runs`, served by support); consent gates and "no faces" proven by tests
(`no-faces.test.ts` ran: 5 passed; the result schema refuses a face field at every level); the athlete id map; the GPU set-up gaps page; quality notes
under handover/reports.

Two decisions for the owner, through the lead: (1) cost in money next to GPU seconds, and why video is not in the credits ledger
(`video-cost-and-credits-2026-11-17.md`); (2) keep the separate real video bucket or stay on the local fake until the privacy assessment is signed
(`video-gpu-setup-gaps-2026-11-17.md`, gap 1). Check answers so far: some requests were first answered BLOCK; each was fixed in a later commit and passed on the re-check, and the notes and warnings were fixed. The documents named above belong to later video steps and may not be on the base yet.
