import { defineQuery } from "#lib/kit/declaration";

export const gradings = defineQuery({
  key: "gradings.get",
  doc: "Gradings the caller can read (staff over the team), newest first.",
  endpoint: { method: "GET", path: "/development/gradings" },
  permission: "member",
  input: `{
    teamId?: Query<"teamId">;
    status?: Query<"status">;
  }`,
  output: "{ sessions: GradingSessionRowWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["GradingSessionRowWire"] }],
  handler: { file: "../actions/api-gradings.action", export: "gradingsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
