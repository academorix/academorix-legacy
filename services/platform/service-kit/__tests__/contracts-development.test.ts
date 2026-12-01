import type {
  AwardShare,
  AwardTemplateView,
  AwardView,
  CardSettingsView,
  CoachNote,
  CoachNoteList,
  PlayerCardExtras,
  SpecialCardView,
  NormTableView,
  PathwayBoard,
  PathwayView,
  PbSuggestionView,
  ProspectView,
  RecordTestResultsOutcome,
  ScoutingNoteView,
  ScoutingOverview,
  TeamTestBoard,
  TestBatteryView,
  TestSessionDetail,
  TestSessionRow,
  WatchListView,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type * as D from "../../../academorix/coaching/player-development/src/modules/development/functions/wire.function";

/*
 * Contract drift check for development's tests, pathways, scouting and awards (type level,
 * like contracts.test.ts): every `DevelopmentApi` result must fit the wire type the endpoint
 * returns, field for field.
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

describe("development wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<TestBatteryView, D.TestBatteryViewWire>>(true),
      fits<Fits<TestSessionRow, D.TestSessionRowWire>>(true),
      fits<Fits<TestSessionDetail, D.TestSessionDetailWire>>(true),
      fits<Fits<RecordTestResultsOutcome, D.RecordTestResultsOutcomeWire>>(true),
      fits<Fits<TeamTestBoard, D.TeamTestBoardWire>>(true),
      fits<Fits<NormTableView, D.NormTableViewWire>>(true),
      fits<Fits<PbSuggestionView, D.PbSuggestionViewWire>>(true),
      fits<Fits<PathwayView, D.PathwayViewWire>>(true),
      fits<Fits<PathwayBoard, D.PathwayBoardWire>>(true),
      fits<Fits<ScoutingOverview, D.ScoutingOverviewWire>>(true),
      fits<Fits<ScoutingNoteView, D.ScoutingNoteViewWire>>(true),
      fits<Fits<ProspectView, D.ProspectViewWire>>(true),
      fits<Fits<WatchListView, D.WatchListViewWire>>(true),
      fits<Fits<AwardTemplateView, D.AwardTemplateViewWire>>(true),
      fits<Fits<AwardView, D.AwardViewWire>>(true),
      fits<Fits<AwardShare, D.AwardShareWire>>(true),
      // player card extras
      fits<Fits<CardSettingsView, D.CardSettingsViewWire>>(true),
      fits<Fits<SpecialCardView, D.SpecialCardViewWire>>(true),
      fits<Fits<PlayerCardExtras, D.PlayerCardExtrasWire>>(true),
      // coach notes
      fits<Fits<CoachNote, D.CoachNoteWire>>(true),
      fits<Fits<CoachNoteList, D.CoachNoteListWire>>(true),
    ]).toHaveLength(21);
  });
});
