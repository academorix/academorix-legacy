import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the facilities service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 5 of 50 endpoints are generated, 45 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "facilities",
  summary: `facilities — spaces on top of scheduling's resources: opening hours, pricing, public
booking rules, sub-divisions, blackouts / maintenance, and bookings (holds + hires) checked
against scheduling's sessions by the same conflict engine.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "facilities",
    migrations: "./migrations",
    entities: [
      "ProfileRow",
      "BlockRow",
      "BookingRow",
      "HireSeriesRow",
      "VenueModelRow",
      "VenueVersionRow",
      "VenueTourRow",
      "PlannedCameraRow",
      "HireTermsRow",
      "HireExtraRow",
      "HireQuoteRow",
      "RecorderCodeRow",
      "RecorderRow",
      "FoundCameraRow",
      "VenueCameraRow",
      "SessionRecordingRow",
      "ArmLeaseRow",
      "RecordingRow",
      "LiveViewRow",
      "LiveInputRow",
      "PhoneCodeRow",
      "StreamInputRow",
      "StreamWindowRow",
      "StreamRetiredRow",
      "StreamArmIntentRow",
      "SessionVideoRow",
      "PriceSuggestionRow",
      "HirePackageRow",
      "HirePackageSaleRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  // by hand (./erasure.ts): it also removes the academy's row in the global `hire_known_tenants` (ACA-749)
  // and the venue recorder's global `recorder_keys` rows (ACA-2832)
  erasure: { mode: "hand" },
  resources: {
    topics: [
      {
        name: "facility-occupancy-changed",
        export: "facilityOccupancyChanged",
        file: "./infra/topics",
      },
      { name: "booking-created", export: "bookingCreated", file: "./infra/topics" },
      { name: "booking-cancelled", export: "bookingCancelled", file: "./infra/topics" },
    ],
  },
  generated: {
    crons: [
      {
        name: "facilities-hire-contact-retention",
        export: "_hireContactRetention",
        title:
          "Clear an outside hirer's name, email and phone 24 months after the hire (first run: dry run)",
        schedule: "20 3 * * *",
        endpoint: {
          file: "./modules/venues/functions/hire-contact-retention",
          export: "purgeHirerContactsDaily",
        },
      },
      {
        name: "facilities-recorder-retention",
        export: "_recorderRetention",
        title: "Purge venue recordings 30 days after they were made",
        schedule: "40 3 * * *",
        endpoint: {
          file: "./modules/venues/functions/recorder-retention",
          export: "recorderRetentionDaily",
        },
      },
      {
        name: "facilities-stream-gate",
        export: "_streamGate",
        title: "Run the consent gate for cameras that stream themselves",
        schedule: "* * * * *",
        endpoint: { file: "./modules/venues/functions/stream-gate", export: "streamGateTick" },
      },
      {
        name: "facilities-stream-retention",
        export: "_streamRetention",
        title: "Tidy camera drafts and purge camera stream recordings after 30 days",
        schedule: "50 3 * * *",
        endpoint: {
          file: "./modules/venues/functions/stream-retention",
          export: "streamRetentionDaily",
        },
      },
      {
        name: "facilities-session-videos",
        export: "_sessionVideos",
        title: "File recorded sessions as their match videos",
        schedule: "*/5 * * * *",
        endpoint: {
          file: "./modules/venues/functions/session-videos",
          export: "sessionVideosTick",
        },
      },
    ],
  },
  order: [
    "facilityDay",
    "facilityUtilisation",
    "bookableFacilities",
    "facilityAvailability",
    "myFacilityBookings",
  ],
  handWritten: {
    endpoints: [
      // the endpoint is called as a function from other code of its own file
      { export: "facilities", file: "./modules/facilities/actions/endpoints.action" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "updateFacility", file: "./modules/facilities/actions/endpoints.action" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "subdivideFacility", file: "./modules/facilities/actions/endpoints.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "addFacilityBlock", file: "./modules/facilities/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "removeFacilityBlock", file: "./modules/facilities/actions/endpoints.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "setFacilitySettings", file: "./modules/facilities/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "facilityBookings", file: "./modules/facilities/actions/endpoints.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "previewFacilityBooking", file: "./modules/facilities/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "createFacilityBooking", file: "./modules/facilities/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "cancelFacilityBooking", file: "./modules/facilities/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "bookFacility", file: "./modules/facilities/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "cancelMyFacilityBooking", file: "./modules/facilities/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "attachBookingOrder", file: "./modules/facilities/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "confirmBookingPayment", file: "./modules/facilities/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "venueImagery", file: "./modules/venues/actions/map-imagery.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryStyle", file: "./modules/venues/actions/map-imagery.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryTile", file: "./modules/venues/actions/map-imagery.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImagerySprite", file: "./modules/venues/actions/map-imagery.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryGlyphs", file: "./modules/venues/actions/map-imagery.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "facilityHireSeries", file: "./modules/facilities/actions/series.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "previewFacilityHireSeries", file: "./modules/facilities/actions/series.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })`
      { export: "createFacilityHireSeries", file: "./modules/facilities/actions/series.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "skipFacilityHireOccurrence", file: "./modules/facilities/actions/series.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "cancelFacilityHireSeries", file: "./modules/facilities/actions/series.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "settleFacilityDeposit", file: "./modules/facilities/actions/series.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "draftVenueFromText", file: "./modules/venue/actions/venue-draft-ai.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern): the transaction is not a plain return or a const
      { export: "venueLive", file: "./modules/venues/actions/venue-live.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "venues", file: "./modules/facilities/actions/venues.action" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "venueModel", file: "./modules/facilities/actions/venues.action" },
      // the permission is checked at a scope computed from the session or the request
      { export: "venueVersions", file: "./modules/facilities/actions/venues.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveVenueDraft", file: "./modules/facilities/actions/venues.action" },
      // the permission is checked at a scope computed from the session or the request
      { export: "publishVenue", file: "./modules/facilities/actions/venues.action" },
      // the permission is checked at a scope computed from the session or the request
      { export: "restoreVenueVersion", file: "./modules/facilities/actions/venues.action" },
      // the flag check (requireHireOn) runs before the permission, and each row is filtered by its own scope
      { export: "hireTerms", file: "./modules/hire/actions/hire-terms.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireTerms", file: "./modules/hire/actions/hire-terms.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireTermsOff", file: "./modules/hire/actions/hire-terms.action" },
      // the flag check (requireHireOn) runs before the permission, and each row is filtered by its own scope
      { export: "hireExtras", file: "./modules/hire/actions/hire-extras.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "createHireExtra", file: "./modules/hire/actions/hire-extras.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "updateHireExtra", file: "./modules/hire/actions/hire-extras.action" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireExtraActive", file: "./modules/hire/actions/hire-extras.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createHireQuote", file: "./modules/hire/actions/hire-quotes.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "hireQuotes", file: "./modules/hire/actions/hire-quotes.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "hireQuote", file: "./modules/hire/actions/hire-quotes.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "setHireQuoteStatus", file: "./modules/hire/actions/hire-quotes.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "replaceHireQuote", file: "./modules/hire/actions/hire-quotes.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteSpaceAvailability", file: "./modules/hire/actions/hire-availability.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeHirerContacts", file: "./modules/venues/functions/hire-contact-retention" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "purgeHirerContactsDaily",
        file: "./modules/venues/functions/hire-contact-retention",
      },
      // The venue recorder (ACA-2832), staff side: behind two flags read before the permission, each row checked at its own scope.
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createRecorderCode", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "recorderCode", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "cancelRecorderCode", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is filtered by its own scope
      { export: "venueCameras", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is checked at its own scope
      { export: "addRecorderCameras", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "updateVenueCamera", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "removeVenueCamera", file: "./modules/venues/functions/recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "unpairRecorder", file: "./modules/venues/functions/recorder-staff" },
      // the permission is checked at a scope computed from the session (scheduling's sessionInfo)
      { export: "setSessionRecording", file: "./modules/venues/functions/recorder-staff" },
      // The venue recorder, the box's side: no session (a one-time code, then the box's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pairRecorder", file: "./modules/venues/functions/recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recorderReport", file: "./modules/venues/functions/recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "announceRecording", file: "./modules/venues/functions/recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recordingUploaded", file: "./modules/venues/functions/recorder-device" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recorderRetentionDaily", file: "./modules/venues/functions/recorder-retention" },
      // The coach live view (ACA-2833), the coach's side: behind three flags read before the permission; a restricted
      // permission checked on the session's team (scheduling's sessionInfo), everyone else not_found.
      // the permission is checked at a scope computed from the session (scheduling's sessionInfo)
      { export: "liveViewCameras", file: "./modules/venues/functions/live-view" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "openLiveView", file: "./modules/venues/functions/live-view" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "renewLiveView", file: "./modules/venues/functions/live-view" },
      // the flag check (requireLiveViewOn) runs before the permission, and the row is the caller's own view
      { export: "endLiveView", file: "./modules/venues/functions/live-view" },
      // The coach live view, the recorder's side: no session (the box's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recorderLiveCheck", file: "./modules/venues/functions/live-view-device" },
      // Cameras that stream themselves (ACA-2830), staff side: behind two flags read before the permission, each row
      // checked at its own scope.
      // the flag check (requireCamerasOn) runs before the permission, and the venue and space are checked at their own scope
      { export: "createStreamCamera", file: "./modules/venues/functions/stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "streamCamera", file: "./modules/venues/functions/stream-staff" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "showStreamKey", file: "./modules/venues/functions/stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "addStreamCamera", file: "./modules/venues/functions/stream-staff" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createPhoneCode", file: "./modules/venues/functions/stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "phoneCode", file: "./modules/venues/functions/stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "cancelPhoneCode", file: "./modules/venues/functions/stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is filtered by its own scope
      { export: "camerasOverview", file: "./modules/venues/functions/cameras-overview" },
      // The phone's side: no session (a one-time code, then the phone's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pairPhone", file: "./modules/venues/functions/phone-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "phoneState", file: "./modules/venues/functions/phone-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "phoneRecord", file: "./modules/venues/functions/phone-device" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "streamGateTick", file: "./modules/venues/functions/stream-gate" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "streamRetentionDaily", file: "./modules/venues/functions/stream-retention" },
      // A session's recording filed as its match video (ACA-2831).
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sessionVideosTick", file: "./modules/venues/functions/session-videos" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordCameraPitch", file: "./modules/venues/functions/camera-pitch" },
      // the flag check (requireTourOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "venueTour", file: "./modules/venues/functions/venue-tour" },
      // the flag check (requireTourOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "setVenueTour", file: "./modules/venues/functions/venue-tour" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteVenueTours", file: "./modules/venues/functions/venue-tour" },
      // the flag check (requireCameraPlanOn) runs before the venue lookup; facilities.view reads at the venue's scope
      { export: "venueCameraPlan", file: "./modules/venues/functions/venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "addPlannedCamera", file: "./modules/venues/functions/venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "updatePlannedCamera", file: "./modules/venues/functions/venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "removePlannedCamera", file: "./modules/venues/functions/venue-camera-plan" },
      // the flag check (requireSpaceMoneyOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "spaceUse", file: "./modules/venues/functions/space-money" },
      // the flag check (requireSpaceMoneyOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "priceSuggestions", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "runPriceSuggestions", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "proposePriceChange", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "approvePriceChange", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "rejectPriceChange", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "withdrawPriceChange", file: "./modules/venues/functions/space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "dismissPriceSuggestion", file: "./modules/venues/functions/space-money" },
      // the flag checks (requireHireOn, requirePackagesOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "hirePackages", file: "./modules/venues/functions/hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "createHirePackage", file: "./modules/venues/functions/hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "updateHirePackage", file: "./modules/venues/functions/hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "setHirePackageActive", file: "./modules/venues/functions/hire-packages" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "approvePackageQuote", file: "./modules/venues/functions/hire-packages" },
      // an api() option the generator does not know (sensitive): option sensitive; the pay link's token never enters the idempotency store
      { export: "sendPackagePayLink", file: "./modules/venues/functions/hire-packages" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "withdrawPackagePayLink", file: "./modules/venues/functions/hire-packages" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteHirePackages", file: "./modules/venues/functions/hire-packages" },
    ],
  },
});
