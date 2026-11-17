import { defineQuery } from "../../../lib/kit/declaration";

export const announcements = defineQuery({
  key: "announcement.list",
  doc: `\`GET /notifications/announcements\` — the announcements feed: sent announcements the caller
received (staff who may send see every sent one), pinned first, newest first, at most 50.
Scheduled ones appear once the deliveries cron releases them.`,
  endpoint: { method: "GET", path: "/notifications/announcements" },
  permission: "member",
  finish: { file: "../announcements", export: "finishAnnouncements", caller: true },
  input: null,
  output: "{ items: AnnouncementWire[]; }",
  typeImports: [{ from: "../wire", names: ["AnnouncementWire"] }],
  handler: { file: "../announcements", export: "announcementsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
