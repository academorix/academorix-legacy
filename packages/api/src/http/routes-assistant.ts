/**
 * Assistant (interest capture, waitlist, saved requests) — NO routes, on purpose.
 *
 * There is no assistant backend and none is warranted yet: the contract (`../assistant.ts`) is
 * "FIXTURE ONLY TODAY — there is no model behind the ✨ assistant", and the engine's home is
 * `os/ai` (Basalt ADR-0083), which is not built. A tenant-scoped "interest" table bolted onto an
 * unrelated service (notifications / tenancy) would be demand telemetry in the wrong place — the
 * product team's "who asked" view is cross-tenant, and the prompts are free text (PII). So
 * `assistantInterest`, `assistantRequests` and `assistantWaitlist` stay on the fixture
 * (coverage: `fixture`) until `os/ai` lands with `/assistant/*`; map them here then.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const ASSISTANT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {};
