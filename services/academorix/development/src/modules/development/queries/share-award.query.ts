import { defineQuery } from "#lib/kit/declaration";

export const shareAward = defineQuery({
  key: "share_award.get",
  doc: "The shareable certificate — `failed_precondition` for a minor without photo consent.",
  endpoint: { method: "GET", path: "/development/awards/:awardId/share" },
  permission: "member",
  input: "{ awardId: string }",
  output: "AwardShareWire",
  typeImports: [{ from: "../functions/wire.function", names: ["AwardShareWire"] }],
  handler: { file: "../actions/api-awards.action", export: "shareAwardHandler" },
  meta: { risk: "L0", app: null, module: "awards", sensitive: false },
});
