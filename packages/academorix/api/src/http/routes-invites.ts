import type { HttpRoutes } from "./routes";

/* Family invites, staff side (`FamilyInvitesApi`) over people's `invites.ts` (spec 052). */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const INVITES_ROUTES: HttpRoutes = {
  familiesToChase: {
    service: "people",
    endpoint: "GET /people/invites/to-chase",
    impl: (c) => () => wire(c.enc.people.familiesToChase()),
  },
  resendFamilyInvite: {
    service: "people",
    endpoint: "PUT /people/invites/:id/resend",
    impl: (c) => (i) =>
      wire(c.enc.people.resendFamilyInvite(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  revokeFamilyInvite: {
    service: "people",
    endpoint: "PUT /people/invites/:id/revoke",
    impl: (c) => (i) =>
      wire(c.enc.people.revokeFamilyInvite(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  confirmFamilyInviteOnPaper: {
    service: "people",
    endpoint: "PUT /people/invites/:id/paper",
    impl: (c) => (i) =>
      wire(
        c.enc.people.confirmFamilyInviteOnPaper(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
};
