import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the facilities service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 5 of 50 endpoints are generated, 45 stay by hand.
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
      { name: "facility-occupancy-changed", export: "facilityOccupancyChanged", file: "./events" },
      { name: "booking-created", export: "bookingCreated", file: "./events" },
      { name: "booking-cancelled", export: "bookingCancelled", file: "./events" },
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
        endpoint: { file: "./hire-contact-retention", export: "purgeHirerContactsDaily" },
      },
      {
        name: "facilities-recorder-retention",
        export: "_recorderRetention",
        title: "Purge venue recordings 30 days after they were made",
        schedule: "40 3 * * *",
        endpoint: { file: "./recorder-retention", export: "recorderRetentionDaily" },
      },
      {
        name: "facilities-stream-gate",
        export: "_streamGate",
        title: "Run the consent gate for cameras that stream themselves",
        schedule: "* * * * *",
        endpoint: { file: "./stream-gate", export: "streamGateTick" },
      },
      {
        name: "facilities-stream-retention",
        export: "_streamRetention",
        title: "Tidy camera drafts and purge camera stream recordings after 30 days",
        schedule: "50 3 * * *",
        endpoint: { file: "./stream-retention", export: "streamRetentionDaily" },
      },
      {
        name: "facilities-session-videos",
        export: "_sessionVideos",
        title: "File recorded sessions as their match videos",
        schedule: "*/5 * * * *",
        endpoint: { file: "./session-videos", export: "sessionVideosTick" },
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
      { export: "facilities", file: "./endpoints" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "updateFacility", file: "./endpoints" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "subdivideFacility", file: "./endpoints" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "addFacilityBlock", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "removeFacilityBlock", file: "./endpoints" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "setFacilitySettings", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "facilityBookings", file: "./endpoints" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "previewFacilityBooking", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "createFacilityBooking", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "cancelFacilityBooking", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "bookFacility", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "cancelMyFacilityBooking", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "attachBookingOrder", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "confirmBookingPayment", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "venueImagery", file: "./map-imagery" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryStyle", file: "./map-imagery" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryTile", file: "./map-imagery" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImagerySprite", file: "./map-imagery" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "venueImageryGlyphs", file: "./map-imagery" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "facilityHireSeries", file: "./series" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "previewFacilityHireSeries", file: "./series" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })`
      { export: "createFacilityHireSeries", file: "./series" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "skipFacilityHireOccurrence", file: "./series" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "cancelFacilityHireSeries", file: "./series" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "settleFacilityDeposit", file: "./series" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "draftVenueFromText", file: "./venue-draft-ai" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern): the transaction is not a plain return or a const
      { export: "venueLive", file: "./venue-live" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "venues", file: "./venues" },
      // the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)
      { export: "venueModel", file: "./venues" },
      // the permission is checked at a scope computed from the session or the request
      { export: "venueVersions", file: "./venues" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveVenueDraft", file: "./venues" },
      // the permission is checked at a scope computed from the session or the request
      { export: "publishVenue", file: "./venues" },
      // the permission is checked at a scope computed from the session or the request
      { export: "restoreVenueVersion", file: "./venues" },
      // the flag check (requireHireOn) runs before the permission, and each row is filtered by its own scope
      { export: "hireTerms", file: "./hire-terms" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireTerms", file: "./hire-terms" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireTermsOff", file: "./hire-terms" },
      // the flag check (requireHireOn) runs before the permission, and each row is filtered by its own scope
      { export: "hireExtras", file: "./hire-extras" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "createHireExtra", file: "./hire-extras" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "updateHireExtra", file: "./hire-extras" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency)
      { export: "setHireExtraActive", file: "./hire-extras" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createHireQuote", file: "./hire-quotes" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "hireQuotes", file: "./hire-quotes" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "hireQuote", file: "./hire-quotes" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "setHireQuoteStatus", file: "./hire-quotes" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "replaceHireQuote", file: "./hire-quotes" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteSpaceAvailability", file: "./hire-availability" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeHirerContacts", file: "./hire-contact-retention" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeHirerContactsDaily", file: "./hire-contact-retention" },
      // The venue recorder (ACA-2832), staff side: behind two flags read before the permission, each row checked at its own scope.
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createRecorderCode", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "recorderCode", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "cancelRecorderCode", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is filtered by its own scope
      { export: "venueCameras", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is checked at its own scope
      { export: "addRecorderCameras", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "updateVenueCamera", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "removeVenueCamera", file: "./recorder-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "unpairRecorder", file: "./recorder-staff" },
      // the permission is checked at a scope computed from the session (scheduling's sessionInfo)
      { export: "setSessionRecording", file: "./recorder-staff" },
      // The venue recorder, the box's side: no session (a one-time code, then the box's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pairRecorder", file: "./recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recorderReport", file: "./recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "announceRecording", file: "./recorder-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recordingUploaded", file: "./recorder-device" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recorderRetentionDaily", file: "./recorder-retention" },
      // The coach live view (ACA-2833), the coach's side: behind three flags read before the permission; a restricted
      // permission checked on the session's team (scheduling's sessionInfo), everyone else not_found.
      // the permission is checked at a scope computed from the session (scheduling's sessionInfo)
      { export: "liveViewCameras", file: "./live-view" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "openLiveView", file: "./live-view" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "renewLiveView", file: "./live-view" },
      // the flag check (requireLiveViewOn) runs before the permission, and the row is the caller's own view
      { export: "endLiveView", file: "./live-view" },
      // The coach live view, the recorder's side: no session (the box's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "recorderLiveCheck", file: "./live-view-device" },
      // Cameras that stream themselves (ACA-2830), staff side: behind two flags read before the permission, each row
      // checked at its own scope.
      // the flag check (requireCamerasOn) runs before the permission, and the venue and space are checked at their own scope
      { export: "createStreamCamera", file: "./stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "streamCamera", file: "./stream-staff" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "showStreamKey", file: "./stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "addStreamCamera", file: "./stream-staff" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "createPhoneCode", file: "./stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "phoneCode", file: "./stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and the row is checked at its own scope
      { export: "cancelPhoneCode", file: "./stream-staff" },
      // the flag check (requireCamerasOn) runs before the permission, and each row is filtered by its own scope
      { export: "camerasOverview", file: "./cameras-overview" },
      // The phone's side: no session (a one-time code, then the phone's credential header).
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pairPhone", file: "./phone-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "phoneState", file: "./phone-device" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "phoneRecord", file: "./phone-device" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "streamGateTick", file: "./stream-gate" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "streamRetentionDaily", file: "./stream-retention" },
      // A session's recording filed as its match video (ACA-2831).
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sessionVideosTick", file: "./session-videos" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordCameraPitch", file: "./camera-pitch" },
      // the flag check (requireTourOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "venueTour", file: "./venue-tour" },
      // the flag check (requireTourOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "setVenueTour", file: "./venue-tour" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteVenueTours", file: "./venue-tour" },
      // the flag check (requireCameraPlanOn) runs before the venue lookup; facilities.view reads at the venue's scope
      { export: "venueCameraPlan", file: "./venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "addPlannedCamera", file: "./venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "updatePlannedCamera", file: "./venue-camera-plan" },
      // the flag check (requireCameraPlanOn) runs before the permission, and the permission is checked at the venue's scope
      { export: "removePlannedCamera", file: "./venue-camera-plan" },
      // the flag check (requireSpaceMoneyOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "spaceUse", file: "./space-money" },
      // the flag check (requireSpaceMoneyOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "priceSuggestions", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "runPriceSuggestions", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "proposePriceChange", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "approvePriceChange", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "rejectPriceChange", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "withdrawPriceChange", file: "./space-money" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flag and money gate run first
      { export: "dismissPriceSuggestion", file: "./space-money" },
      // the flag checks (requireHireOn, requirePackagesOn) and the money gate run before the permission, and each row is filtered by its own scope
      { export: "hirePackages", file: "./hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "createHirePackage", file: "./hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "updateHirePackage", file: "./hire-packages" },
      // the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })` (hireIdempotency), and the flags and money gate run first
      { export: "setHirePackageActive", file: "./hire-packages" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "approvePackageQuote", file: "./hire-packages" },
      // an api() option the generator does not know (sensitive): option sensitive; the pay link's token never enters the idempotency store
      { export: "sendPackagePayLink", file: "./hire-packages" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "withdrawPackagePayLink", file: "./hire-packages" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteHirePackages", file: "./hire-packages" },
    ],
  },
});
