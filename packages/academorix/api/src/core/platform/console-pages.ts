import type { MembershipsApi } from "../academy/memberships";
import type { PrivateSessionsApi } from "../academy/private-sessions";
import type { RegionsApi } from "./regions";
import type { RegistersApi } from "../academy/registers";
import type { RostersApi } from "../academy/rosters";
import type { StaffApi } from "../academy/staff";
import type { TrialsApi } from "../academy/trials";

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
    StaffApi {}

export * from "../academy/memberships";
export * from "../academy/private-sessions";
export * from "./regions";
export * from "../academy/registers";
export * from "../academy/rosters";
export * from "../academy/staff";
export * from "../academy/trials";
