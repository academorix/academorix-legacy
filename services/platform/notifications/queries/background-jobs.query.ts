import { defineQuery } from "../../../lib/kit/declaration";

export const backgroundJobs = defineQuery({
  key: "background_job.list",
  doc: null,
  endpoint: { method: "GET", path: "/notifications/jobs" },
  permission: "member",
  input: null,
  output: "{ items: BackgroundJob[]; }",
  typeImports: [{ from: "@academorix/domain", names: ["BackgroundJob"] }],
  handler: { file: "../jobs", export: "backgroundJobsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
