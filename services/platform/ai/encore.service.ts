import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/ai/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("ai");

/**
 * ai — the platform AI engine (os tier, apps/academorix/docs/src/internal/adr/0007-ai-engine.md). Product-agnostic: it knows
 * providers (Amazon Bedrock by default, Anthropic), per-tenant enablement, rate limits, usage
 * metering, PII redaction and the audit of each call — never coaches, athletes or families.
 * Product services (today `assistant`) build the allow-listed context and call `ai.generate` /
 * `ai.stream` through `~encore/clients`; this service never calls them back.
 */
export default new Service("ai", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
