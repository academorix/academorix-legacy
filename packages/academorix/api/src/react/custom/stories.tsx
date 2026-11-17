import type { EndpointSpec } from "../../endpoint-registry";
import { useEndpointQuery } from "../endpoint-hooks";

/*
 * Auto stories hooks (plan ai-full-scope §17). Generated (F15): the four writes (create, edit,
 * approve, discard) come from `generated/hooks/stories.ts`; the file next to this one
 * (`../stories.tsx`) re-exports them under the names screens import. The queue read stays here: it
 * maps defaults onto its filters (`status` open, `fixtureId` optional), which a generated read
 * (one params object) cannot keep. The queue is keyed `storyDrafts`; every write refreshes it. The endpoints answer not_found while `stories.auto` is off: treat that as "not
 * available here" and hide the entry. Who may decide is the server's `canApprove`.
 */

const drafts: EndpointSpec = {
  resource: "storyDrafts",
  op: "list",
  method: "GET",
  params: ["status", "fixtureId"],
};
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
