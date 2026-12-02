/**
 * The Developers changelog (the HelpChangelog board, ACA-2680): each change to the public API, the
 * day its commit landed and what it points at. The day is the commit's, read from git
 * (scripts/developers.test.mjs checks both), and every operation it names is in the generated
 * catalogue (apps/academorix/docs/src/internal/api/actions.json), so an entry never points at an endpoint that does not exist.
 * The words are in lib/developers-copy.ts, by `id`.
 *
 * Plain TypeScript a Node test can run as it is.
 */

export type ChangelogArea = "api-keys" | "webhooks" | "mcp";

export const CHANGELOG_AREAS: readonly ChangelogArea[] = ["api-keys", "webhooks", "mcp"];

export type ChangelogRef =
  /** An operation of the catalogue, shown as its method and path. */
  | { kind: "operation"; key: string }
  /** A place in the app or the console, shown as its path of names. */
  | { kind: "place" };

export interface ChangelogEntry {
  id: string;
  /** The day the commit landed, `YYYY-MM-DD`. */
  day: string;
  /** The commit that made the change (an abbreviated hash). */
  commit: string;
  area: ChangelogArea;
  ref: ChangelogRef;
}

/** Newest first. */
export const DEV_CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: "connected-apps",
    day: "2026-11-12",
    commit: "7480ea92f3",
    area: "mcp",
    ref: { kind: "place" },
  },
  {
    id: "rotate-key",
    day: "2026-11-10",
    commit: "f4a95359c3",
    area: "api-keys",
    ref: { kind: "operation", key: "identity.rotateApiKey" },
  },
  {
    id: "mcp-server",
    day: "2026-10-25",
    commit: "c4e661123a",
    area: "mcp",
    ref: { kind: "operation", key: "assistant.mcp" },
  },
  {
    id: "webhooks",
    day: "2026-10-17",
    commit: "42b109b3d1",
    area: "webhooks",
    ref: { kind: "operation", key: "webhooks.catalog" },
  },
  {
    id: "scoped-keys",
    day: "2026-10-17",
    commit: "8de1181d80",
    area: "api-keys",
    ref: { kind: "operation", key: "identity.createApiKey" },
  },
  {
    id: "api-keys",
    day: "2026-10-11",
    commit: "5994cd0f2a",
    area: "api-keys",
    ref: { kind: "operation", key: "identity.listApiKeys" },
  },
];
