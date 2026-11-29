import { defineAction } from "../../../lib/kit/declaration";

export const rescheduleFixture = defineAction({
  key: "reschedule_fixture.run",
  doc: null,
  endpoint: { method: "PUT", path: "/competition/fixtures/:fixtureId/schedule" },
  permission: "member",
  idempotency: { op: "rescheduleFixture" },
  audit: { action: "fixture.scheduled" },
  finish: { file: "../endpoints", export: "finishRescheduleFixture", caller: true },
  input: "RescheduleRequest",
  output: "FixtureDetailWire",
  typeImports: [
    { from: "../wire", names: ["FixtureDetailWire"] },
    { from: "../endpoints", names: ["RescheduleRequest"] },
  ],
  handler: { file: "../endpoints", export: "rescheduleFixtureHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
