import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the facilities service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, erasure.ts and api.ts. Literals only. Texts (doc, request, response) are
 * copied character for character from the source they replace: the typed client copies each
 * doc, and the catalogue records each request text.
 *
 * Eleven endpoints are generated. The others stay by hand (handWritten below, with the reason
 * of each): the generated wrapper has one transaction and one audit line, and a write that
 * records its audit with a `dedupeKey` after several publishes, or whose key is a body field,
 * does not fit that shape without changing what it does.
 *
 * The order of the one generated write (`setFacilitySettings`) is the order it had by hand: the
 * permission before the replay.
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
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `facilities' part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — venues, resources and their settings are operational data.
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      { name: "facility-occupancy-changed", export: "facilityOccupancyChanged", file: "./events" },
      { name: "booking-created", export: "bookingCreated", file: "./events" },
      { name: "booking-cancelled", export: "bookingCancelled", file: "./events" },
    ],
  },
  order: [
    "facilities",
    "setFacilitySettings",
    "facilityDay",
    "facilityUtilisation",
    "bookableFacilities",
    "facilityAvailability",
    "myFacilityBookings",
    "venues",
    "venueModel",
    "venueVersions",
    "venueLive",
  ],
  handWritten: {
    endpoints: [
      // two transactions of different kinds (`withTenant`, then `withScope` for the caller's grants)
      { export: "facilityBookings", file: "./bookings" },
      // a POST that is a read: no idempotency key, no audit (a query cannot be a POST)
      { export: "previewFacilityBooking", file: "./bookings" },
      // the audit line is recorded after the commit by `afterCreate` with a `dedupeKey`, after two publishes and before a live notice: not an ActionResult audit
      { export: "createFacilityBooking", file: "./bookings" },
      // the permission is checked inside the transaction at the booking's scope, and the audit, the cancel event and the live notice follow only when the row changed, with a `dedupeKey`
      { export: "cancelFacilityBooking", file: "./bookings" },
      // two transactions with a settings read between, then `createBooking`; its audit is `afterCreate`'s with a `dedupeKey`
      { export: "bookFacility", file: "./bookings" },
      // same as cancelFacilityBooking: audit only when the row changed, with a `dedupeKey`, and a member rule inside the transaction
      { export: "cancelMyFacilityBooking", file: "./bookings" },
      // internal (expose: false) with tags: ["writes-as-caller"]; the generator writes exposed endpoints only
      { export: "attachBookingOrder", file: "./bookings" },
      // internal (expose: false) with tags: ["writes-as-caller"]; the generator writes exposed endpoints only
      { export: "confirmBookingPayment", file: "./bookings" },
      // its live notice names the resource "facility" (the console's live table maps that word), while hooks and the catalogue name the endpoint's resource "facilities"; the declaration has one `meta.resource` for both
      { export: "updateFacility", file: "./facility-writes" },
      // same as updateFacility: the live notice names "facility", the hooks resource is "facilities"
      { export: "subdivideFacility", file: "./facility-writes" },
      // a dry run skips the idempotency replay, and publishes, audit and live notice follow the commit in a fixed order
      { export: "addFacilityBlock", file: "./blocks" },
      // reads and writes through `withScope`, not `withTenant`
      { export: "removeFacilityBlock", file: "./blocks" },
      // two transactions of different kinds (`withTenant`, then `withScope`)
      { export: "facilityHireSeries", file: "./series" },
      // a POST that is a read: no idempotency key, no audit
      { export: "previewFacilityHireSeries", file: "./series" },
      // one `afterCreate` per occurrence (events, audit with a `dedupeKey`, live notice) between the commit and the series' own audit line
      { export: "createFacilityHireSeries", file: "./series" },
      // audit, cancel event and live notice only when the row changed, with a `dedupeKey`
      { export: "skipFacilityHireOccurrence", file: "./series" },
      // audit and live notice only when something changed, with a `dedupeKey`, after one cancel event per occurrence
      { export: "cancelFacilityHireSeries", file: "./series" },
      // three transactions and a call to commerce between them, with a compensating write when the refund fails
      { export: "settleFacilityDeposit", file: "./series" },
      // `idempotencyKey` is a body field, not the `Idempotency-Key` header: the generator refuses it and changing it would change the wire
      { export: "saveVenueDraft", file: "./venues" },
      // `idempotencyKey` is a body field, not the `Idempotency-Key` header (same as saveVenueDraft)
      { export: "publishVenue", file: "./venues" },
      // `idempotencyKey` is a body field, not the `Idempotency-Key` header (same as saveVenueDraft)
      { export: "restoreVenueVersion", file: "./venues" },
      // `idempotencyKey` is a body field and the endpoint carries `sensitive: true`, which the generator does not know
      { export: "draftVenueFromText", file: "./venue-draft-ai" },
      // internal demo-seed endpoint (expose: false, no auth option)
      { export: "demoCoverage", file: "./demo-data" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeAll", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
