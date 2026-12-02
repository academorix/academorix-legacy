import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

/** Family invites (invitee side). Wire shapes are structurally the contract's (all strings). */
export const FAMILY_INVITE_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  previewFamilyInvite: {
    service: "people",
    // ACA-2952 R1: the token in the body, never the path.
    endpoint: "POST /people/invites/preview",
    impl: (c) => (token) => c.enc.people.previewFamilyInvite({ token }),
  },
  myFamilyInvites: {
    service: "people",
    endpoint: "GET /people/invites/mine",
    impl: (c) => () => c.enc.people.myFamilyInvites(),
  },
  acceptFamilyInvite: {
    service: "people",
    endpoint: "PUT /people/invites/:id/accept",
    impl: (c) => (i) =>
      c.enc.people.acceptFamilyInvite(i.id, {
        idempotencyKey: i.idempotencyKey,
        dateOfBirth: i.dateOfBirth,
      }),
  },
  declineFamilyInvite: {
    service: "people",
    endpoint: "PUT /people/invites/:id/decline",
    impl: (c) => (i) =>
      c.enc.people.declineFamilyInvite(i.id, { idempotencyKey: i.idempotencyKey }),
  },
};
