import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { SetMorningBriefInput } from "../platform/assistant-brief";
import type { EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * The morning brief (ACA-2736). The server decides whether it is available, which channels can
 * carry it and whose opt-out link is whose.
 *
 *   useMorningBrief      my brief here and the channel options
 *   useSetMorningBrief   switch it on (time, zone, channels, language) or off
 *   useStopMorningBrief  the opt-out link's press (no idempotency key: a second press says "already")
 */

const brief: EndpointSpec = { resource: "assistantMorningBrief", op: "get", method: "GET" };
const setBrief: EndpointSpec = {
  resource: "assistantMorningBrief",
  op: "update",
  method: "PUT",
  invalidates: ["assistantMorningBrief"],
};

export const useMorningBrief = (enabled = true) =>
  useEndpointQuery(brief, {}, (api) => api.morningBrief(), { enabled });

export const useSetMorningBrief = () =>
  useEndpointMutation(setBrief, (api, input: SetMorningBriefInput) => api.setMorningBrief(input));

export const useStopMorningBrief = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.stopMorningBrief>[0]) => api.stopMorningBrief(input),
    onSettled: () => qc.invalidateQueries({ queryKey: [brief.resource] }),
  });
};
