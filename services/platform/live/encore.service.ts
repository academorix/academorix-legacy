import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "#lib/read-only";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("live");

/**
 * live — "this list changed, refetch it" for the apps' tables. Owners publish `record-changed`
 * v1 (ids only) from their write paths; one authenticated `streamOut` per client
 * (`/live/changes`) forwards the events of the caller's tenant whose scope sits inside the
 * caller's granted paths. Fan-out across instances reuses presence's relay (shared cache log).
 * No database: a change notice is ephemeral, and the client refetches through the owner's API.
 */
export default new Service("live", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    suspendedGuard,
  ],
});
