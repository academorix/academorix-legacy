import { defineQuery } from "../../../../../../lib/kit/declaration";

/** One session with its metrics and EPTS timeline (if fetched). */
export const wearableSession = defineQuery({
  key: "wearable_session.get",
  doc: "One session with its metrics and EPTS timeline (if fetched).",
  endpoint: { method: "GET", path: "/wearables/sessions/:id" },
  permission: "member",
  prepare: { file: "../../../../sessions", export: "prepareWearableSessionId" },
  finish: { file: "../../../../sessions", export: "finishWearableSession" },
  input: "{ id: string }",
  output: "WearableSessionDetailWire",
  typeImports: [{ from: "../../../../sessions", names: ["WearableSessionDetailWire"] }],
  handler: { file: "../../../../sessions", export: "wearableSessionHandler" },
});
