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
  endpoints: [
    {
      kind: "query",
      name: "facilities",
      doc: "Every space with inherited hours / pricing, blocks and upcoming bookings. `facilities.view`.",
      http: { method: "GET", path: "/facilities", expose: true, auth: true },
      permission: { key: "facilities.view", scope: null },
      request: `{
    branchScopeId?: Query<"branchScopeId">;
  }`,
      response: `{
    facilities: FacilityViewWire[];
    settings: { publicBookingEnabled: boolean; currency: string };
    branches: {
      scopeId: string;
      name: string;
      currency: string;
      timeZone: string;
      location: { lat: number; lng: number } | null;
    }[];
    can: { manage: boolean; book: boolean };
  }`,
      typeImports: [{ from: "./wire", names: ["FacilityViewWire"] }],
      handler: { file: "./facility-console", export: "facilitiesHandler" },
      meta: { risk: "L0", app: null, sensitive: false },
    },
    {
      kind: "action",
      name: "setFacilitySettings",
      doc: "The academy switch for app booking and the billing currency. `facilities.manage`.",
      http: { method: "PUT", path: "/facilities/settings", expose: true, auth: true },
      permission: { key: "facilities.manage", scope: null },
      idempotency: { op: "setFacilitySettings" },
      audit: { action: "facility.updated" },
      prepare: { file: "./facility-console", export: "prepareSetFacilitySettings" },
      request: `{
    idempotencyKey: Header<"Idempotency-Key">;
    publicBookingEnabled: boolean;
    currency?: string;
  }`,
      response: "{ publicBookingEnabled: boolean; currency: string }",
      typeImports: [],
      handler: { file: "./facility-console", export: "setFacilitySettingsHandler" },
      meta: {
        risk: "L2",
        app: null,
        resource: "facilities",
        invalidates: ["facilities"],
        live: false,
        sensitive: false,
      },
    },
    {
      kind: "query",
      name: "facilityDay",
      doc: "The day board: open hours and everything on each space. `facilities.view`.",
      http: { method: "GET", path: "/facilities/day", expose: true, auth: true },
      permission: { key: "facilities.view", scope: null },
      prepare: { file: "./facility-console", export: "prepareFacilityDay" },
      request: `{
    date: Query<"date">;
    branchScopeId?: Query<"branchScopeId">;
  }`,
      response: `{
    date: string;
    timeZone: string;
    rows: {
      facility: { resourceId: string; label: string; depth: number; kind: string };
      open: { start: string; end: string }[];
      items: {
        id: string;
        kind: string;
        title: string;
        start: string;
        end: string;
        resourceId: string;
        status?: string;
      }[];
    }[];
  }`,
      typeImports: [],
      handler: { file: "./facility-console", export: "facilityDayHandler" },
      meta: { risk: "L0", app: null, sensitive: false },
    },
    {
      kind: "query",
      name: "facilityUtilisation",
      doc: "Utilisation with hire revenue over up to 3 months. `facilities.view`.",
      http: { method: "GET", path: "/facilities/utilisation", expose: true, auth: true },
      permission: { key: "facilities.view", scope: null },
      prepare: { file: "./facility-console", export: "prepareFacilityUtilisation" },
      request: `{
    from: Query<"from">;
    to: Query<"to">;
    branchScopeId?: Query<"branchScopeId">;
  }`,
      response: `{
    from: string;
    to: string;
    totals: {
      availableMinutes: number;
      usedMinutes: number;
      utilisation: number;
      hireRevenueMinor: number;
      hireCount: number;
    };
    rows: {
      resourceId: string;
      name: string;
      availableMinutes: number;
      usedMinutes: number;
      utilisation: number;
      hireRevenueMinor: number;
      hireCount: number;
    }[];
  }`,
      typeImports: [],
      handler: { file: "./facility-console", export: "facilityUtilisationHandler" },
      meta: { risk: "L0", app: null, resource: "facilities", sensitive: false },
    },
    {
      kind: "query",
      name: "bookableFacilities",
      doc: "Spaces opted in to app booking, with their prices and rules.",
      http: { method: "GET", path: "/facilities/bookable", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./facility-app", export: "prepareBookable", caller: true },
      request: null,
      response: `{
    enabled: boolean;
    facilities: {
      resourceId: string;
      label: string;
      name: string;
      kind: string;
      branchName: string;
      timeZone: string;
      pricing: PricingWire;
      rules: PublicRulesWire;
    }[];
  }`,
      typeImports: [{ from: "./wire", names: ["PricingWire", "PublicRulesWire"] }],
      handler: { file: "./facility-app", export: "bookableFacilitiesHandler" },
      meta: { risk: "L2", app: null, resource: "facilities", sensitive: false },
    },
    {
      kind: "query",
      name: "facilityAvailability",
      doc: "Free start times on a date for `minutes`, each with its quote.",
      http: { method: "GET", path: "/facilities/availability", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./facility-app", export: "prepareFacilityAvailability", caller: true },
      request: `{
    resourceId: Query<"resourceId">;
    date: Query<"date">;
    minutes: Query<number, "minutes">;
  }`,
      response: `{
    slots: { start: string; end: string; quote: QuoteWire }[];
  }`,
      typeImports: [{ from: "./wire", names: ["QuoteWire"] }],
      handler: { file: "./facility-app", export: "facilityAvailabilityHandler" },
      meta: { risk: "L2", app: null, sensitive: false },
    },
    {
      kind: "query",
      name: "myFacilityBookings",
      doc: "The caller's own hires, newest first.",
      http: { method: "GET", path: "/facilities/my-bookings", expose: true, auth: true },
      permission: "member",
      request: null,
      response: "{ items: BookingViewWire[] }",
      typeImports: [{ from: "./wire", names: ["BookingViewWire"] }],
      handler: { file: "./facility-app", export: "myFacilityBookingsHandler" },
      meta: { risk: "L0", app: null, resource: "facilities", sensitive: false },
    },
    {
      kind: "query",
      name: "venues",
      doc: null,
      http: { method: "GET", path: "/facilities/venues", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./venue-reads", export: "prepareVenues", caller: true, async: true },
      request: null,
      response: "{ venues: VenueSummaryWire[] }",
      typeImports: [{ from: "./venues", names: ["VenueSummaryWire"] }],
      handler: { file: "./venue-reads", export: "venuesHandler" },
      meta: { risk: "L0", app: null, resource: "facilities", sensitive: false },
    },
    {
      kind: "query",
      name: "venueModel",
      doc: null,
      http: { method: "GET", path: "/facilities/venues/:venueId/model", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./venue-reads", export: "prepareVenueModel", caller: true, async: true },
      request: "{ venueId: string; draft?: Query<boolean> }",
      response: "VenueModelWire",
      typeImports: [{ from: "./venues", names: ["VenueModelWire"] }],
      handler: { file: "./venue-reads", export: "venueModelHandler" },
      meta: { risk: "L2", app: null, sensitive: false },
    },
    {
      kind: "query",
      name: "venueVersions",
      doc: null,
      http: {
        method: "GET",
        path: "/facilities/venues/:venueId/versions",
        expose: true,
        auth: true,
      },
      permission: "member",
      prepare: { file: "./venue-reads", export: "prepareVenueVersions", caller: true, async: true },
      request: "{ venueId: string }",
      response: "{ items: VenueVersionWire[] }",
      typeImports: [{ from: "./venues", names: ["VenueVersionWire"] }],
      handler: { file: "./venue-reads", export: "venueVersionsHandler" },
      meta: { risk: "L2", app: null, sensitive: false },
    },
    {
      kind: "query",
      name: "venueLive",
      doc: null,
      http: { method: "GET", path: "/facilities/venues/:venueId/live", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./venue-live", export: "prepareVenueLive", caller: true, async: true },
      request: "{ venueId: string; at?: Query<string> }",
      response: "VenueLiveWire",
      typeImports: [{ from: "./venue-live", names: ["VenueLiveWire"] }],
      handler: { file: "./venue-live", export: "venueLiveHandler" },
      meta: { risk: "L0", app: null, sensitive: false },
    },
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
