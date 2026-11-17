import { defineQuery } from "../../../../../../lib/kit/declaration";

/** One athlete's Footbar link as the family / athlete / coach sees it. */
export const footbarStatus = defineQuery({
  key: "footbar_status.get",
  doc: "One athlete's Footbar link as the family / athlete / coach sees it.",
  endpoint: { method: "GET", path: "/wearables/footbar/status/:athleteId" },
  permission: "member", // the rule is requireForAthlete(wearables.view) on the placement rows, inside the transaction
  prepare: { file: "../../../../connect", export: "prepareAthleteId" }, // fromPublicId("athlete", ...)
  finish: { file: "../../../../connect", export: "finishConnectionView" },
  input: "{ athleteId: string }",
  output: "WearableConnectionViewWire",
  typeImports: [{ from: "../../../../connect", names: ["WearableConnectionViewWire"] }],
  handler: { file: "../../../../connect", export: "footbarStatusHandler" },
});
