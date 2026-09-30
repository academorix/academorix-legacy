#!/usr/bin/env node
// ContextBudgetCheck: monitors context growth and suggests phased execution
// Triggered on every 10th tool call to remind agent to work in phases
import { readStdin, context } from "./_io.mjs";

const _input = await readStdin();
const toolCallCount = parseInt(process.env.CLAUDE_TOOL_CALL_COUNT || "0", 10);
const PHASE_SIZE = 10; // Suggest compaction every N tool calls

// Only check every PHASE_SIZE calls to minimize overhead
if (toolCallCount > 0 && toolCallCount % PHASE_SIZE === 0) {
  const phase = Math.floor(toolCallCount / PHASE_SIZE);
  const reminder = [
    `[CONTEXT HEALTH — Phase ${phase}]`,
    `Tool calls: ${toolCallCount} | Consider:`,
    "- Complete current unit of work",
    "- Summarize progress in a mission log",
    "- Run `/compact` to reset context before the next phase",
    "- Load only needed files for next task",
    "",
    "Prefer: Small execution phases → Compact → Continue",
    "Avoid: Giant conversation → Context exceeded",
  ].join("\n");

  context("ContextBudgetCheck", reminder);
}

process.exit(0);
