import { defineAction } from "#lib/kit/declaration";

export const rescheduleFixture = defineAction({
  key: "reschedule_fixture.run",
  doc: null,
  endpoint: { method: "PUT", path: "/competition/fixtures/:fixtureId/schedule" },
  permission: "member",
  idempotency: { op: "rescheduleFixture" },
  audit: { action: "fixture.scheduled" },
  finish: { file: "./endpoints.action", export: "finishRescheduleFixture", caller: true },
  input: "RescheduleRequest",
  output: "FixtureDetailWire",
  typeImports: [
    { from: "../functions/wire.function", names: ["FixtureDetailWire"] },
    { from: "./endpoints.action", names: ["RescheduleRequest"] },
  ],
  handler: { file: "./endpoints.action", export: "rescheduleFixtureHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
