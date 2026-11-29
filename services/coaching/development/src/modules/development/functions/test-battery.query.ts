import { defineQuery } from "../../../../../../lib/kit/declaration";

export const testBattery = defineQuery({
  key: "test_battery.get",
  doc: "The tests a team's sport runs at its age group. Staff over the team only.",
  endpoint: { method: "GET", path: "/development/teams/:teamId/battery" },
  permission: "member",
  input: "{ teamId: string }",
  output: "TestBatteryViewWire",
  typeImports: [{ from: "./wire", names: ["TestBatteryViewWire"] }],
  handler: { file: "../actions/api-tests", export: "testBatteryHandler" },
  meta: { risk: "L0", app: null, module: "performance", sensitive: false },
});
