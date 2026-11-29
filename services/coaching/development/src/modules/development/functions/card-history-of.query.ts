import { defineQuery } from "../../../../../../lib/kit/declaration";

export const cardHistoryOf = defineQuery({
  key: "card_history_of.get",
  doc: "One card per season for one sport (the last assessment of each season), oldest first.",
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/card-history" },
  permission: "member",
  input: `{
    athleteId: string;
    sportKey?: Query<"sportKey">;
  }`,
  output: "{ sportKey: string; history: CardHistoryEntryWire[] }",
  typeImports: [{ from: "./wire", names: ["CardHistoryEntryWire"] }],
  handler: { file: "../actions/api-cards", export: "cardHistoryOfHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
