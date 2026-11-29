import type { AiPermissionGroup } from "@academorix/api";
import type { AiPermissionId, AiPermissionPreset } from "@academorix/domain";

/*
 * The Permissions tab's pure parts (plan ai-full-scope §14), free of runtime imports so
 * scripts/__tests__/sidekick.test.mjs can load them directly. Nothing here decides what the AI may do:
 * the rows, counts and locks are the server's answer; this only filters what is shown.
 */

export const PRESETS: readonly AiPermissionPreset[] = ["read_only", "ask_first", "custom"];

/**
 * Custom's search: groups whose rows match the text (by the shown label, case- and
 * accent-insensitive), each keeping only its matching rows and the server's own counts.
 */
export function filterGroups(
  groups: readonly AiPermissionGroup[],
  search: string,
  label: (id: AiPermissionId) => string,
): AiPermissionGroup[] {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const q = norm(search);
  if (!q) return [...groups];
  return groups
    .map((g) => ({ ...g, permissions: g.permissions.filter((p) => norm(label(p.id)).includes(q)) }))
    .filter((g) => g.permissions.length > 0);
}
