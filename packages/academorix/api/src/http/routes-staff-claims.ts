import type { HttpRoutes } from "./routes";

/*
 * Staff claims (ACA-1507) — spread into `HTTP_ROUTES`: training hours against a credential
 * (services/care/safety) and mileage claims (services/money/finance). The wire is the contract field
 * for field (`routes.fit.ts`); a mileage claim answers its expense id and journey (the expense
 * itself is read through the expense hooks).
 */

export const STAFF_CLAIMS_ROUTES: HttpRoutes = {
  myTraining: {
    service: "safety",
    endpoint: "GET /safety/my-training",
    impl: (c) => () => c.enc.safety.myTraining(),
  },
  trainingHoursBoard: {
    service: "safety",
    endpoint: "GET /safety/training-hours",
    impl: (c) => () => c.enc.safety.trainingHoursBoard(),
  },
  credentialTraining: {
    service: "safety",
    endpoint: "GET /safety/credentials/:credentialId/training",
    impl: (c) => (q) => c.enc.safety.credentialTraining(q.credentialId),
  },
  logTraining: {
    service: "safety",
    endpoint: "POST /safety/credentials/:credentialId/training",
    impl: (c) => (i) =>
      c.enc.safety.logTraining(i.credentialId, {
        idempotencyKey: i.idempotencyKey,
        minutes: i.minutes,
        title: i.title,
        doneOn: i.doneOn,
        certificateFileId: i.certificateFileId,
      }),
  },
  setTrainingTarget: {
    service: "safety",
    endpoint: "PUT /safety/credentials/:credentialId/training-target",
    impl: (c) => (i) =>
      c.enc.safety.setTrainingTarget(i.credentialId, {
        idempotencyKey: i.idempotencyKey,
        minutesRequired: i.minutesRequired,
      }),
  },
  mileagePolicy: {
    service: "finance",
    endpoint: "GET /finance/mileage",
    impl: (c) => () => c.enc.finance.mileagePolicy(),
  },
  setMileagePolicy: {
    service: "finance",
    endpoint: "PUT /finance/mileage",
    impl: (c) => (i) =>
      c.enc.finance.setMileagePolicy({
        idempotencyKey: i.idempotencyKey,
        ratePerKmMinor: i.ratePerKmMinor,
        categoryId: i.categoryId,
      }),
  },
  submitMileageClaim: {
    service: "finance",
    endpoint: "POST /finance/mileage/claims",
    impl: (c) => async (i) => {
      const r = await c.enc.finance.submitMileageClaim({
        idempotencyKey: i.idempotencyKey,
        branchScopeId: i.branchScopeId,
        staffId: i.staffId,
        from: { label: i.from.label, venueId: i.from.venueId },
        to: { label: i.to.label, venueId: i.to.venueId },
        distanceM: i.distanceM,
        returnTrip: i.returnTrip,
        incurredOn: i.incurredOn,
        purpose: i.purpose,
      });
      return { expenseId: r.expense.id, mileage: r.mileage };
    },
  },
  mileageClaim: {
    service: "finance",
    endpoint: "GET /finance/mileage/claims/:expenseId",
    impl: (c) => (q) => c.enc.finance.mileageClaim(q.expenseId),
  },
};
