/*
 * Which assistant the sheet runs (pure; mode.test.ts). The chat agent only with `ai.agent` on
 * and a realtime connection (none in fixture builds); saved conversations only on top of it with
 * `ai.threads`. Anything else is the sheet as it was before the agent: one-shot drafts through
 * `assistantRun`, no socket, no thread reads.
 */
export function chatMode(flags: { agent: boolean; threads: boolean }, hasRealtime: boolean) {
  const agent = flags.agent && hasRealtime;
  return { agent, saved: agent && flags.threads };
}
