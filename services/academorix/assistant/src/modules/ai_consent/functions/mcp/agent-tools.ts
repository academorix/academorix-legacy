import { AI_TOOL_PERMISSION, formatMoney } from "@academorix/domain";
import { z } from "zod";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { profileOf } from "../../../chat/functions/profile.function";
import { toolsFor } from "../../../agent/functions";
import { UNKNOWN_HANDLE } from "../../../chat/functions/turn.function";
import type {
  ApprovalPreview,
  ReadTool,
  ToolContext,
  WriteTool,
} from "../../../chat/functions/types.function";
import { agentWrites, personaFlags } from "../../../chat/services/chat-agent.service";
import { aiPermissionsFor } from "../../../sidekick/actions/permissions.action";
import { APPROVE_IN_ACADEMORIX } from "../security/approval-source";
import { guardModelFacts } from "../security/tool-output";
import { mcpDescription, mcpInputSchema, structured, toolTitle } from "./agent-tools-rule";
import { OUTSIDE_WRITES_OFF, type OutsidePreview } from "../approvals/outside-rule";
import {
  askToConfirm,
  isBillingTool,
  mcpApproval,
  NO_CALL_CONTEXT,
  outsidePolicy,
  toolErrorOf,
  waitingResult,
  type CallContext,
} from "./billing-tools";
import { agentToolEligible, MCP_AGENT_TOOL_SCOPE, type McpToolDef } from "./catalogue";
import { resolveHandles, sealHandles, type HandleOwner } from "./handles";
import { toolError, toolText, type ToolResult } from "./protocol";

/*
 * Every role's tools for outside assistants (ACA-2725): the chat agent's own tools, the same
 * objects the in-app Assistant runs (agent/tools), offered by the same rules (`toolsFor`: the
 * person's grants, their persona flags, `ai.agent.writeTools`, their AI permissions), then narrowed
 * to the ones with a connector scope and off the never list (catalogue.ts). Nothing is copied: a
 * fix to a chat tool is a fix here.
 *
 * A read runs as the person and answers its allow-listed model facts, with records named by sealed
 * handles (handles.ts) and through `guardModelFacts`. A write previews as the person and parks a
 * single-use confirmation in the store the chat's approval card uses (confirmations.ts), bound to
 * this tool, these exact arguments and the resolved write; it runs only after the person approved
 * it from a control the model can't operate, exactly as the billing writes do (billing-tools.ts),
 * including the outside approval bound to the preview for the OAuth grant that asked (ACA-2723,
 * `ai.approvals.outside`; the card is the server's preview, never the model's words).
 */

type Caller = AuthData & { tenantID: string; userID: string };

type RunnableTool = ReadTool | WriteTool;

/** An adapted tool: its catalogue definition and the chat tool behind it. */
export interface AgentMcpTool {
  def: McpToolDef;
  tool: RunnableTool;
}

const LOCALE = "en";

function jsonSchemaOf(tool: RunnableTool): unknown {
  try {
    return z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" });
  } catch {
    return { type: "object", properties: {} };
  }
}

/** The definition of one eligible chat tool, or null (no AI permission for it: never offered). */
export function adaptAgentTool(tool: RunnableTool): AgentMcpTool | null {
  const scope = Object.hasOwn(MCP_AGENT_TOOL_SCOPE, tool.name)
    ? MCP_AGENT_TOOL_SCOPE[tool.name]
    : undefined;
  const permission = Object.hasOwn(AI_TOOL_PERMISSION, tool.name)
    ? AI_TOOL_PERMISSION[tool.name]
    : undefined;
  if (!scope || !permission || !agentToolEligible(tool.name)) return null;
  const write = tool.kind === "write";
  return {
    tool,
    def: {
      name: tool.name,
      title: toolTitle(tool.name),
      description: mcpDescription(tool.description, write),
      inputSchema: mcpInputSchema(jsonSchemaOf(tool), write),
      annotations: write
        ? { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
        : { readOnlyHint: true, openWorldHint: false },
      kind: write ? "write" : "read",
      scope,
      permission,
      audiences: tool.audiences,
      optIn: false,
    },
  };
}

/**
 * The chat tools this person is offered, adapted. The billing tools are served by their
 * hand-written MCP versions (record ids, not handles), so their chat twins are left out.
 */
export async function agentToolsFor(a: Caller): Promise<AgentMcpTool[]> {
  const profile = profileOf(a);
  const personas = await personaFlags(a, profile);
  const writes = await agentWrites(a, profile, personas);
  const allowed = (await aiPermissionsFor(a))?.allowed ?? null;
  const offered = toolsFor(a, profile, writes, {
    studio: false,
    video: false,
    videoAsk: false,
    allowed,
    personas,
  });
  const out: AgentMcpTool[] = [];
  for (const t of offered) {
    if (t.kind === "ui" || isBillingTool(t.name)) continue;
    const adapted = adaptAgentTool(t);
    if (adapted) out.push(adapted);
  }
  return out;
}

/** A preview as text: the server's title, lines and amount (never the model's words). */
function previewText(p: ApprovalPreview): string {
  const amount = p.amount ? [formatMoney(p.amount)] : [];
  return [p.title, ...p.lines, ...amount].join("\n");
}

/** The outside approval's card: the server's preview as it is (ACA-2723). */
const previewCard = (p: ApprovalPreview): OutsidePreview => ({
  title: p.title,
  lines: [...p.lines],
  amount: p.amount ? { amountMinor: p.amount.amountMinor, currency: p.amount.currency } : null,
});

/**
 * One call of an adapted chat tool, as the person. Product errors become a tool error (the client
 * may correct the call); nothing here throws for a refused input.
 */
export async function callAgentTool(
  a: Caller,
  owner: HandleOwner,
  t: AgentMcpTool,
  args: Record<string, unknown>,
  call: CallContext = NO_CALL_CONTEXT,
): Promise<ToolResult> {
  const input = Object.fromEntries(Object.entries(args).filter(([k]) => k !== "confirmationToken"));
  const resolved = await resolveHandles(owner, input);
  if (!resolved.ok)
    return toolError(
      resolved.reason === "unknown_handle"
        ? UNKNOWN_HANDLE
        : "Too many records in one call: name at most 50.",
    );
  const parsed = z.safeParse(t.tool.input, resolved.input);
  if (!parsed.success) return toolError(`Invalid input for ${t.def.name}.`);
  const ctx: ToolContext = { handles: resolved.handles, locale: LOCALE };
  const answer = async (model: unknown): Promise<ToolResult> => {
    const facts = guardModelFacts(
      await sealHandles(owner, resolved.handles, resolved.sealed, model),
    ).value;
    return toolText(JSON.stringify(facts), structured(facts));
  };
  try {
    if (t.tool.kind === "read") {
      const out = await t.tool.run(parsed.data, ctx);
      return answer(out.model);
    }
    const tool = t.tool;
    const p = await tool.preview(parsed.data, ctx);
    const ask = previewText(p.preview);
    const mode = await outsidePolicy(a, call);
    // Switched off since the preview: an earlier token changes nothing either.
    if (mode === "off") return toolError(OUTSIDE_WRITES_OFF);
    const yes = await mcpApproval(a, tool.name, args, p.subject);
    if (yes === "waiting")
      return waitingResult(
        typeof args.confirmationToken === "string" ? args.confirmationToken : "",
        `${ask}\n\nStill waiting. ${APPROVE_IN_ACADEMORIX}`,
        p.preview,
      );
    const run = async (confirmed: Parameters<typeof tool.run>[0]): Promise<ToolResult> =>
      answer((await tool.run(confirmed, p.subject, ctx)).model);
    if (!yes)
      return askToConfirm(
        a,
        call,
        mode,
        tool.name,
        args,
        p.subject,
        ask,
        p.preview,
        previewCard(p.preview),
        run,
      );
    return run(yes);
  } catch (e) {
    // ACA-2893: the confirmation store's refusal answers retryable, never "not confirmed".
    return toolErrorOf(e);
  }
}
