/**
 * Person registry routes — the Academorix ID lookup and the family's page of IDs
 * (`services/platform/identity/person-registry`). The registry is gated server-side (`PERSON_REGISTRY_ENABLED`,
 * blocked on the data-residency decision), so the service is NOT in `DEFAULT_HTTP_SERVICES`:
 * switch it on with the gate, not before.
 */
import type { SharedRecord } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type {
  FamilyAcademorixIds,
  FamilyLinkRequest,
  PersonLinksOverview,
  PersonLinkView,
} from "../academy/person-links";
import type { HttpRoute, RouteContext } from "./routes";

/** Wire → contract: the wire widens branded ids and statuses to string (see routes.ts `wire`). */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const PERSON_REGISTRY_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  // The wire answers the contract's `FamilyAcademorixIds` with branded ids and statuses widened
  // to string (checked in `routes-integrations.fit.ts`).
  myAcademorixIds: {
    service: "person-registry",
    endpoint: "GET /person-registry/my-ids",
    impl: (c) => async () => wire<FamilyAcademorixIds>(c.enc.person_registry.myAcademorixIds()),
  },

  // `{ found }` and nothing else — a miss and a wrong date of birth are the same answer; past
  // the rate limit (10 / hour per caller) the backend answers `resource_exhausted`.
  lookupAcademorixId: {
    service: "person-registry",
    endpoint: "POST /person-registry/lookup",
    impl: (c) => async (input) =>
      c.enc.person_registry.lookupPerson({
        academorixId: input.personId,
        dateOfBirth: input.dateOfBirth,
      }),
  },

  // --- Academorix ID links (academy side: console) -------------------------------------------------
  // Writes answer the backend's raw link; the contract's view (names, direction, can-flags) is the
  // overview's row for it, read right after — one source for both.
  personLinks: {
    service: "person-registry",
    endpoint: "GET /person-registry/overview",
    impl: (c) => () => wire<PersonLinksOverview>(c.enc.person_registry.linksOverview()),
  },
  requestPersonLink: {
    service: "person-registry",
    endpoint: "POST /person-registry/link-requests + GET /person-registry/overview",
    impl: (c) => async (input) => {
      const l = await c.enc.person_registry.requestLink({
        idempotencyKey: input.idempotencyKey,
        academorixId: input.personId,
        dateOfBirth: input.dateOfBirth,
        fields: [...input.fields],
        purpose: input.purpose,
        requesterAthleteId: input.athleteId ?? null,
      });
      return sentView(c, l.id);
    },
  },
  withdrawPersonLink: {
    service: "person-registry",
    endpoint: "POST /person-registry/link-requests/:id/end + GET /person-registry/overview",
    impl: (c) => async (input) => {
      await c.enc.person_registry.endLinkRequest(input.linkId, {
        idempotencyKey: input.idempotencyKey,
      });
      return sentView(c, input.linkId);
    },
  },
  // Sent + approved only, projected to the granted fields; every read is audited server-side.
  sharedPersonRecord: {
    service: "person-registry",
    endpoint: "GET /person-registry/link-requests/:id/shared",
    impl: (c) => (linkId) => wire<SharedRecord>(c.enc.person_registry.sharedRecord(linkId)),
  },

  // --- Academorix ID links (family side: app) ------------------------------------------------------
  decidePersonLink: {
    service: "person-registry",
    endpoint: "POST /person-registry/link-requests/:id/decide + GET /person-registry/my-ids",
    impl: (c) => async (input) => {
      await c.enc.person_registry.decideLinkRequest(input.linkId, {
        idempotencyKey: input.idempotencyKey,
        approve: input.approve,
        ...(input.fields ? { fields: [...input.fields] } : {}),
      });
      return familyView(c, input.linkId);
    },
  },
  revokePersonLink: {
    service: "person-registry",
    endpoint: "POST /person-registry/link-requests/:id/end + GET /person-registry/my-ids",
    impl: (c) => async (input) => {
      await c.enc.person_registry.endLinkRequest(input.linkId, {
        idempotencyKey: input.idempotencyKey,
      });
      return familyView(c, input.linkId);
    },
  },
};

/** The academy's view of one of its sent links (from the overview). */
async function sentView(c: RouteContext, linkId: string): Promise<PersonLinkView> {
  const o = await wire<PersonLinksOverview>(c.enc.person_registry.linksOverview());
  const v = o.sent.find((l) => l.id === linkId);
  if (!v) throw new ApiError("not_found", "Link not found");
  return v;
}

/** The family's view of one request they decide (from my-ids). */
async function familyView(c: RouteContext, linkId: string): Promise<FamilyLinkRequest> {
  const ids = await wire<FamilyAcademorixIds>(c.enc.person_registry.myAcademorixIds());
  const v = ids.requests.find((r) => r.id === linkId);
  if (!v) throw new ApiError("not_found", "Request not found");
  return v;
}
