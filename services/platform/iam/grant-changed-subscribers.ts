/**
 * @file grant-changed-subscribers.ts
 * @description Every subscription to `iam.grant-changed`, by name (ACA-2929). Each one acts on a
 * grant that was given or revoked:
 *
 *   safety-dsl-rota             care/safety: the safeguarding lead rota (holders of `dsl`)
 *   community-leavers           comms/community: a leaver's published posts are held
 *   marketing-site-coach-role   comms/marketing: the academy website's coach cache is dropped
 *   tenancy-staff-photo-leavers platform/tenancy: a leaver's staff photo stops being shown
 *
 * Purpose: one list the registration test (grant-changed-subscribers.test.ts) holds the source to,
 * so a subscription renamed, moved out of its service or dropped fails loudly; and the list the
 * Encore suites load (grant-changed-testing.ts) so `encore test` delivers to all four.
 * Boundary: pure data; no import.
 * Runtime: any.
 * Governing contract: Linear ACA-2929 (CTO addendum: the whole grant-changed topic).
 */

/** One subscription to `grant-changed`: its name, its service folder, file and export. */
export interface GrantChangedSubscriber {
  /** The Encore subscription name (the second argument of `new Subscription`). */
  name: string;
  /** The service folder under services/ (it holds the service's encore.service.ts). */
  service: string;
  /** The file that declares it, from services/. */
  file: string;
  /** The exported constant holding the Subscription. */
  exportName: string;
}

/** The four subscriptions to `grant-changed`, in the order of the brief. */
export const GRANT_CHANGED_SUBSCRIBERS: readonly GrantChangedSubscriber[] = [
  {
    name: "safety-dsl-rota",
    service: "care/safety",
    file: "care/safety/wiring.ts",
    exportName: "_dsl",
  },
  {
    name: "community-leavers",
    service: "comms/community",
    file: "comms/community/lifecycle.ts",
    exportName: "_leavers",
  },
  {
    name: "marketing-site-coach-role",
    service: "comms/marketing",
    file: "comms/marketing/site-coach-cache.ts",
    exportName: "_siteCoachRoles",
  },
  {
    name: "tenancy-staff-photo-leavers",
    service: "platform/tenancy",
    file: "platform/tenancy/staff-photos.ts",
    exportName: "_staffPhotoLeavers",
  },
];
