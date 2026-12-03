import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "#lib/read-only";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("presence");

/**
 * presence — who is viewing or editing a record (spec 047 Phase 1): one authenticated
 * `streamInOut` per client (`/presence`), Rooms keyed by the tenant from AuthData and admitted
 * by the record's owner, Participant state in the shared cache with a 30 s TTL, fan-out across
 * instances through the `presence-fanout` topic. No database: presence is ephemeral.
 */
export default new Service("presence", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    suspendedGuard,
  ],
});
