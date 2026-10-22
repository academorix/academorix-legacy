import type { Id } from "@academorix/domain";

import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Coach notes hooks, on the generator's runtime half (keys `["coachNotes", op, params]`; a write
 * refreshes every "coachNotes" read — the feed and the athlete's list show the same note).
 */

const athleteNotes: EndpointSpec = {
  resource: "coachNotes",
  op: "list",
  method: "GET",
  params: ["athleteId"],
  paginated: "cursor",
};
const coachNotes: EndpointSpec = {
  resource: "coachNotes",
  op: "list",
  method: "GET",
  params: ["teamId"],
  paginated: "cursor",
};
const addCoachNote: EndpointSpec = {
  resource: "coachNotes",
  op: "create",
  method: "POST",
  invalidates: ["coachNotes"],
};
const setCoachNoteVisibility: EndpointSpec = {
  resource: "coachNotes",
  op: "action",
  method: "PUT",
  invalidates: ["coachNotes"],
};

export const useAthleteNotes = (athleteId: Id<"athlete"> | null | undefined) =>
  useEndpointQuery(
    athleteNotes,
    { athleteId: athleteId ?? "" },
    (api, p) => api.athleteNotes(p.athleteId as Id<"athlete">),
    { enabled: !!athleteId },
  );

export const useCoachNotes = (teamId?: Id<"team"> | null) =>
  useEndpointQuery(coachNotes, { feed: true, teamId: teamId ?? null }, (api, p) =>
    api.coachNotes(p.teamId ? { teamId: p.teamId } : {}),
  );

export const useAddCoachNote = () =>
  useEndpointMutation(addCoachNote, (api, input: Parameters<typeof api.addCoachNote>[0]) =>
    api.addCoachNote(input),
  );

export const useSetCoachNoteVisibility = () =>
  useEndpointMutation(
    setCoachNoteVisibility,
    (api, input: Parameters<typeof api.setCoachNoteVisibility>[0]) =>
      api.setCoachNoteVisibility(input),
  );
