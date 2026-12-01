/*
 * The preview operator (row 14.25): one sign-in account that exists only in preview environments,
 * on the support roster, so the Playwright preview project (apps/academorix/journeys/src/__tests__/preview) can read the
 * recorded inbox through the operator-only test endpoints (support/test-outbox.ts). Created by
 * tenancy/preview-seed.ts with the `DemoAccountPassword` secret as its password; identity accepts
 * the address only where fakes are allowed (services/platform/service-kit/provider-mode.ts), never in staging or
 * production. `.test` is a reserved top-level domain: the address can never receive mail.
 */
export const PREVIEW_OPERATOR = {
  email: "operator@preview.academorix.test",
  name: "Preview Operator",
  givenName: "Preview",
  familyName: "Operator",
} as const;
