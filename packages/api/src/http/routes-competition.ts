/**
 * Competition service routes — fixtures, matches, results, tables.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const COMPETITION_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  // Competitions
  competitions: {
    service: "competition",
    endpoint: "GET /competition",
    impl: (c) => async () => {
      throw new Error("Competitions endpoint not yet implemented");
    },
  },

  competition: {
    service: "competition",
    endpoint: "GET /competition/:competitionId",
    impl: (c) => async (competitionId: string) => {
      throw new Error("Competition endpoint not yet implemented");
    },
  },

  createCompetition: {
    service: "competition",
    endpoint: "POST /competition",
    impl: (c) => async (input) => {
      throw new Error("Create competition endpoint not yet implemented");
    },
  },

  // Fixtures
  fixtures: {
    service: "competition",
    endpoint: "GET /competition/fixtures",
    impl: (c) => async (query) => {
      throw new Error("Fixtures endpoint not yet implemented");
    },
  },

  fixture: {
    service: "competition",
    endpoint: "GET /competition/fixtures/:fixtureId",
    impl: (c) => async (fixtureId: string) => {
      throw new Error("Fixture endpoint not yet implemented");
    },
  },

  rescheduleFixture: {
    service: "competition",
    endpoint: "PUT /competition/fixtures/:fixtureId/reschedule",
    impl: (c) => async (input) => {
      throw new Error("Reschedule fixture endpoint not yet implemented");
    },
  },

  enterFixtureResult: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/result",
    impl: (c) => async (input) => {
      throw new Error("Enter fixture result endpoint not yet implemented");
    },
  },

  // Event load and team load
  eventLoad: {
    service: "competition",
    endpoint: "GET /competition/load/events",
    impl: (c) => async (query) => {
      throw new Error("Event load endpoint not yet implemented");
    },
  },

  teamLoad: {
    service: "competition",
    endpoint: "GET /competition/load/teams",
    impl: (c) => async (query) => {
      throw new Error("Team load endpoint not yet implemented");
    },
  },
};
