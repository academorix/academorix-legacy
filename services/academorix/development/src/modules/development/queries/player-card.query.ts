import { defineQuery } from "#lib/kit/declaration";

export const playerCard = defineQuery({
  key: "player_card.get",
  doc: "The player card of one placement: current values, suggested pre-fill, the rendered card.",
  endpoint: { method: "GET", path: "/development/cards/:enrollmentId" },
  permission: "member",
  input: "{ enrollmentId: string }",
  output: "CardViewWire",
  typeImports: [{ from: "../functions/wire.function", names: ["CardViewWire"] }],
  handler: { file: "../actions/api-cards.action", export: "playerCardHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
