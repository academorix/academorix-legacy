import { studio } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { boardFacts } from "../../chat/functions/studio-boards.function";
import type { ReadTool } from "../../chat/functions/types.function";

/*
 * Coach Studio for the chat agent (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 13, C11,
 * flag `ai.studio.agent`, off). One read tool: the boards the coach can open, from the studio
 * service AS THE CALLER (`GET /studio/boards` applies Studio's own read rules), by handle only.
 *
 * The agent never changes a board. To propose a change it answers with a `studio_proposal`
 * action block (blocks.ts): the app opens that board in Coach Studio with the instruction in the
 * Studio AI box, the EDITOR runs the existing `POST /studio/ai/proposals` on the board on screen
 * (unsaved edits count), and the coach applies or rejects it there. Nothing in the assistant
 * calls the proposal endpoint (tools.test.ts checks the source), so nothing auto-applies and
 * nothing is metered twice.
 *
 * What the model reads (agent/studio-boards.ts `boardFacts`): title, team name, mode, last
 * update — never tokens, notes or players; a title with health / safeguarding words is left out.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export function studioTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "my_boards",
      description:
        "The Coach Studio boards the person can open (most recently updated first): title, team, mode and last update, each with a handle. Use a board's handle in a studio_proposal action to suggest a change; you can't change a board yourself.",
      audiences: ["staff"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const { boards } = await studio.studioBoards({}, { authData: a });
        const f = boardFacts(boards, (r) => ctx.handles.add(r));
        return { model: f.model, raw: f.model, records: f.records };
      },
    },
  ];
}
