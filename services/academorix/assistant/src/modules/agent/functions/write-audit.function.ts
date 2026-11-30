import type { AuthData } from "#lib/auth-data";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import type { ConfirmChannel } from "../../chat/services/confirmations.service";

/*
 * `assistant.tool_executed` for a phase 4 write (agent/tools/{coach,athlete,finance}.ts): the
 * tool, the channel and counts — never the text that was sent. Deduplicated on the write's
 * Idempotency-Key, so a replayed write records once.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export async function auditToolWrite(
  a: Caller,
  o: {
    tool: string;
    channel: ConfirmChannel;
    key: string;
    target: { type: string; id: string; athleteId?: string | null };
    counts?: Record<string, number>;
  },
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: "assistant.tool_executed",
    dedupeKey: `assistant-tool:${o.key}`,
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
    target: {
      type: o.target.type,
      id: o.target.id,
      label: o.tool,
      ...(o.target.athleteId ? { athleteId: o.target.athleteId } : {}),
    },
    changes: [
      { field: "tool", after: o.tool, class: "internal" },
      { field: "channel", after: o.channel, class: "internal" },
      ...Object.entries(o.counts ?? {}).map(([field, after]) => ({
        field,
        after,
        class: "internal" as const,
      })),
    ],
  });
}
