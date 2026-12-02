import { defineQuery } from "#lib/kit/declaration";

export const reportSchedules = defineQuery({
  key: "report_schedules.get",
  doc: null,
  endpoint: { method: "GET", path: "/reports/schedules" },
  permission: "member",
  prepare: { file: "../actions/endpoints.action", export: "prepareReportSchedules", caller: true },
  input: null,
  output: "{ schedules: ReportScheduleViewWire[] }",
  typeImports: [
    { from: "../../reports/functions/wire.function", names: ["ReportScheduleViewWire"] },
  ],
  handler: { file: "../actions/endpoints.action", export: "reportSchedulesHandler" },
  meta: { risk: "L3", app: null, sensitive: false, module: "reports" },
});
