/*
 * The Assistant tool names the planner's tool module contributes (ACA-1310, planner row P6; ADR 0084 section 2): declared
 * here, beside the tool (planner.function.ts), and only registered by the agent's closed set (names.function.ts
 * `AGENT_TOOL_NAMES`), which no longer lists a planner name by hand (`central-list`, inventory row 16). They move with the
 * tool into the planner's own module in its contribution wave (ADR 0084 section 11, wave 5).
 *
 * Pure and import-free on purpose: names.function.ts reads this list while it loads, so nothing here may import a file that
 * reads the closed set back (chat/functions/tool-cap.function.ts does).
 */

/** The planner's Assistant tools: read-only advice on the plan on screen, offered only on a planner page. */
export const PLANNER_TOOL_NAMES = ["planner_advise_options"] as const;
