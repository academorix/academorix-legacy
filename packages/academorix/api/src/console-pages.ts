import type { MembershipsApi } from "./memberships";
import type { PrivateSessionsApi } from "./private-sessions";
import type { RegionsApi } from "./regions";
import type { RegistersApi } from "./registers";
import type { RostersApi } from "./rosters";
import type { SessionCreditsApi } from "./session-credits";
import type { StaffApi } from "./staff";
import type { TrialsApi } from "./trials";

/*
 * The console pages that left "planned" on 2026-09-29 — Regions, Rosters, Trials, Private
 * sessions, Registers, Memberships. One interface so `AcademorixClient` extends them in one
 * line; each area's contract lives in its own file.
 */
export interface ConsolePagesApi
  extends
    RegionsApi,
    RostersApi,
    TrialsApi,
    PrivateSessionsApi,
    RegistersApi,
    MembershipsApi,
    SessionCreditsApi,
    StaffApi {}

export * from "./memberships";
export * from "./private-sessions";
export * from "./regions";
export * from "./registers";
export * from "./rosters";
export * from "./session-credits";
export * from "./staff";
export * from "./trials";
