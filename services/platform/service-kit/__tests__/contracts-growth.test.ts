import type {
  AthletePerformance,
  AttendanceAnalytics,
  AwardShare,
  AwardView,
  CompetitionDetail,
  CompetitionRow,
  EnterResultOutcome,
  FixtureDetail,
  NormTableView,
  OwnerSnapshot,
  PathwayBoard,
  PbSuggestionView,
  RecordTestResultsOutcome,
  ReportCatalog,
  ReportDigest,
  ReportRun,
  ReportScheduleView,
  SavedReportView,
  ScoutingOverview,
  TeamTestBoard,
  TestBatteryView,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  CompetitionDetailWire,
  CompetitionRowWire,
  EnterResultOutcomeWire,
  FixtureDetailWire,
} from "../../../academorix/coaching/competitions/src/modules/competition/functions/wire.function";
import type {
  AthletePerformanceWire,
  AwardShareWire,
  AwardViewWire,
  NormTableViewWire,
  PathwayBoardWire,
  PbSuggestionViewWire,
  RecordTestResultsOutcomeWire,
  ScoutingOverviewWire,
  TeamTestBoardWire,
  TestBatteryViewWire,
} from "../../../academorix/coaching/player-development/src/modules/development/functions/wire.function";
import type {
  AttendanceAnalyticsWire,
  OwnerSnapshotWire,
  ReportCatalogWire,
  ReportDigestWire,
  ReportRunWire,
  ReportScheduleViewWire,
  SavedReportViewWire,
} from "../../../academorix/insights/reports/src/modules/reports/functions/wire.function";

/*
 * Contract drift check for the growth services (development, competition, reports) — the
 * same type-level `Fits` as platform/service-kit/__tests__/contracts.test.ts, kept in its own file so concurrent agents
 * don't edit one list. A renamed or missing field fails `pnpm typecheck` here.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("growth wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<TestBatteryView, TestBatteryViewWire>>(true),
      fits<Fits<RecordTestResultsOutcome, RecordTestResultsOutcomeWire>>(true),
      fits<Fits<TeamTestBoard, TeamTestBoardWire>>(true),
      fits<Fits<AthletePerformance, AthletePerformanceWire>>(true),
      fits<Fits<NormTableView, NormTableViewWire>>(true),
      fits<Fits<PbSuggestionView, PbSuggestionViewWire>>(true),
      fits<Fits<PathwayBoard, PathwayBoardWire>>(true),
      fits<Fits<ScoutingOverview, ScoutingOverviewWire>>(true),
      fits<Fits<AwardView, AwardViewWire>>(true),
      fits<Fits<AwardShare, AwardShareWire>>(true),
      fits<Fits<CompetitionRow, CompetitionRowWire>>(true),
      fits<Fits<CompetitionDetail, CompetitionDetailWire>>(true),
      fits<Fits<FixtureDetail, FixtureDetailWire>>(true),
      fits<Fits<EnterResultOutcome, EnterResultOutcomeWire>>(true),
      fits<Fits<ReportCatalog, ReportCatalogWire>>(true),
      fits<Fits<AttendanceAnalytics, AttendanceAnalyticsWire>>(true),
      fits<Fits<ReportRun, ReportRunWire>>(true),
      fits<Fits<SavedReportView, SavedReportViewWire>>(true),
      fits<Fits<ReportScheduleView, ReportScheduleViewWire>>(true),
      fits<Fits<ReportDigest, ReportDigestWire>>(true),
      fits<Fits<OwnerSnapshot, OwnerSnapshotWire>>(true),
    ]).toHaveLength(21);
  });
});
