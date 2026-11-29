import type { EndpointSpec } from "../endpoint-registry";
import type { StoriesApi } from "../comms/stories";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Auto stories hooks (plan ai-full-scope §17). The queue is keyed `storyDrafts`; every write
 * refreshes it. The endpoints answer not_found while `stories.auto` is off: treat that as "not
 * available here" and hide the entry. Who may decide is the server's `canApprove`.
 */

type In<K extends keyof StoriesApi> = Parameters<StoriesApi[K]>[0];

const drafts: EndpointSpec = {
  resource: "storyDrafts",
  op: "list",
  method: "GET",
  params: ["status", "fixtureId"],
};
const write = (op: "create" | "update" | "action"): EndpointSpec => ({
  resource: "storyDrafts",
  op,
  method: op === "update" ? "PATCH" : "POST",
  invalidates: ["storyDrafts"],
});

/** The drafts the caller decides (open by default). */
export const useStoryDrafts = (
  q: { status?: "open" | "decided" | "all"; fixtureId?: string | null } = {},
  enabled = true,
) =>
  useEndpointQuery(
    drafts,
    { status: q.status ?? "open", fixtureId: q.fixtureId ?? "" },
    (api, p) =>
      api.storyDrafts({
        status: p.status as "open" | "decided" | "all",
        ...(p.fixtureId ? { fixtureId: p.fixtureId } : {}),
      }),
    { enabled },
  );

/** A coach starts a story (player of the match, a result, a highlight, the drill of the week). */
export const useCreateStoryDraft = () =>
  useEndpointMutation(write("create"), (api, input: In<"createStoryDraft">) =>
    api.createStoryDraft(input),
  );

/** Edit captions, audience or "save to highlights" on an open draft. */
export const useEditStoryDraft = () =>
  useEndpointMutation(write("update"), (api, input: In<"editStoryDraft">) =>
    api.editStoryDraft(input),
  );

/** Approve and post: the story goes to the team's (or academy's) community stories for 24 hours. */
export const useApproveStoryDraft = () =>
  useEndpointMutation(write("action"), (api, input: In<"approveStoryDraft">) =>
    api.approveStoryDraft(input),
  );

export const useDiscardStoryDraft = () =>
  useEndpointMutation(write("action"), (api, input: In<"discardStoryDraft">) =>
    api.discardStoryDraft(input),
  );
