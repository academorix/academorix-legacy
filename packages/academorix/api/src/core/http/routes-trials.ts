import type { HttpRoutes } from "./routes";

/*
 * Teams › Trials (`TrialsApi`) over people's endpoints (`services/academorix/people/src/modules/trials/actions/trials.action.ts`).
 * Spread into `HTTP_ROUTES` (routes.ts) — its own file so parallel lanes don't edit the same
 * table. Every method is mapped, so they ride the `people` switch with the rest of the
 * enrollment pipeline (converting files a registration people already serves). The wire cast
 * is made honest by `services/platform/service-kit/contracts-trials.test.ts` and the `trials` contract scenario.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const TRIALS_ROUTES: HttpRoutes = {
  trialBoard: {
    service: "people",
    endpoint: "GET /people/trials",
    impl: (c) => () => wire(c.enc.people.trialBoard()),
  },
  createTrialSlot: {
    service: "people",
    endpoint: "POST /people/trials/slots",
    impl: (c) => (i) => wire(c.enc.people.createTrialSlot({ ...i })),
  },
  inviteTrialCandidate: {
    service: "people",
    endpoint: "POST /people/trials/candidates",
    impl: (c) => (i) =>
      wire(
        c.enc.people.inviteTrialCandidate({
          ...i,
          child: { ...i.child },
          guardian: { ...i.guardian },
        }),
      ),
  },
  recordTrialAttendance: {
    service: "people",
    endpoint: "PUT /people/trials/candidates/:candidateId/attendance",
    impl: (c) => (i) =>
      wire(
        c.enc.people.recordTrialAttendance(i.candidateId, {
          idempotencyKey: i.idempotencyKey,
          attended: i.attended,
        }),
      ),
  },
  decideTrialCandidate: {
    service: "people",
    endpoint: "PUT /people/trials/candidates/:candidateId/decision",
    impl: (c) => (i) =>
      wire(
        c.enc.people.decideTrialCandidate(i.candidateId, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          note: i.note ?? null,
        }),
      ),
  },
  convertTrialCandidate: {
    service: "people",
    endpoint: "PUT /people/trials/candidates/:candidateId/convert",
    impl: (c) => (i) =>
      wire(c.enc.people.convertTrialCandidate(i.candidateId, { idempotencyKey: i.idempotencyKey })),
  },
  // Trial-day video (video.trialDay): the video consent on the trial registration.
  recordTrialVideoConsent: {
    service: "people",
    endpoint: "PUT /people/trials/candidates/:candidateId/video-consent",
    impl: (c) => (i) =>
      wire(
        c.enc.people.recordTrialVideoConsent(i.candidateId, {
          idempotencyKey: i.idempotencyKey,
          granted: i.granted,
          givenBy: i.givenBy,
          paperForm: i.paperForm ? { ...i.paperForm } : null,
          attest: i.attest,
          attestationVersion: i.attestationVersion,
        }),
      ),
  },
  // ACA-2584: the family app's own answer to the trial video consent (a paper form or fresh).
  myTrialVideoConsents: {
    service: "people",
    endpoint: "GET /people/trials/video-consents/mine",
    impl: (c) => () => wire(c.enc.people.myTrialVideoConsents()),
  },
  setMyTrialVideoConsent: {
    service: "people",
    endpoint: "PUT /people/trials/candidates/:candidateId/video-consent/mine",
    impl: (c) => (i) =>
      wire(
        c.enc.people.setMyTrialVideoConsent(i.candidateId, {
          idempotencyKey: i.idempotencyKey,
          granted: i.granted,
          textVersion: i.textVersion,
        }),
      ),
  },
  trialVideoPaperFormFileUrl: {
    service: "people",
    endpoint: "GET /people/trials/candidates/:candidateId/video-consent/paper-form/file",
    impl: (c) => (id) => wire(c.enc.people.trialVideoPaperFormFileUrl(id)),
  },
};
