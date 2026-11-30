import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the facilities service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * packages/academorix/cli/src/core/scripts/codemod/codemods/to-declaration.script.mjs; 5 of 50 endpoints are generated, 45 stay by hand.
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
      "HireTermsRow",
      "HireExtraRow",
      "HireQuoteRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `facilities' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — venues, resources and their settings are operational data.
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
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
    ],
  },
});
