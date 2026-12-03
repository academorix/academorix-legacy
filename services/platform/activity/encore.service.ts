import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/activity/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("activity");

/**
 * activity — record identity and collaboration (spec 056 §14, §16; D8, D10), product-agnostic:
 * the human display id of a record (ATH-000123, per-tenant sequence), revocable QR tokens that
 * resolve to a record, and the Activity of a record — comments with replies, mentions,
 * attachments, reactions, edit / delete / resolve / pin. It never reads another service's
 * records: a record is its type + public id; the owning screen decides who opens it.
 */
export default new Service("activity", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
