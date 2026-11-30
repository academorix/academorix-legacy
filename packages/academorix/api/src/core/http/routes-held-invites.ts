import type { HttpRoutes } from "./routes";

/*
 * Held family invites (`HeldInvitesApi`, held-invites.ts) over people's `held-invites.ts`. Sending
 * them is `sendHeldFamilyInvites` in routes-history-import.ts (one method per endpoint).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const HELD_INVITES_ROUTES: HttpRoutes = {
  heldInviteCount: {
    service: "people",
    endpoint: "GET /people/invites/held-count",
    impl: (c) => () => wire(c.enc.people.heldInviteCount()),
  },
};
