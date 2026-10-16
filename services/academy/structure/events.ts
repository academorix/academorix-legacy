// Re-export topics from tenancy (they are defined there, not here)
export {
  seasonChanged,
  ageRuleChanged,
  windowChanged as registrationWindowChanged,
} from "../../platform/tenancy/events";
export type { RegistrationWindowV1 } from "../../platform/tenancy/events";

/**
 * Structure's events are the shared structure topics above (owned by tenancy's `events.ts`;
 * published here when a season, registration window or age rule changes). Subscribers: people,
 * scheduling, development, competition, reports, safety. Every event carries a revision so
 * subscribers can drop out-of-order redeliveries. Organisations, branches and teams are scope
 * nodes: their creation and moves travel on `scope-changed` / `team-changed` (tenancy).
 */
