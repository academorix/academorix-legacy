import type { HttpRoutes } from "./routes";

/* Held family invites (`HeldInvitesApi`, held-invites.ts) over people's `invites.ts` / `held-invites.ts`. */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const HELD_INVITES_ROUTES: HttpRoutes = {
  heldInviteCount: {
    service: "people",
    endpoint: "GET /people/invites/held-count",
    impl: (c) => () => wire(c.enc.people.heldInviteCount()),
  },
  sendHeldInvites: {
    service: "people",
    endpoint: "POST /people/invites/send-held",
    impl: (c) => (i) =>
      wire(
        c.enc.people.sendHeldFamilyInvites({
          idempotencyKey: i.idempotencyKey,
          ...(i.athleteIds ? { athleteIds: [...i.athleteIds] } : {}),
        }),
      ),
  },
};
