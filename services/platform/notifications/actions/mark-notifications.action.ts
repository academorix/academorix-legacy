import { defineAction } from "../../../lib/kit/declaration";

export const markNotifications = defineAction({
  key: "notification.mark",
  doc: `\`POST /notifications/mark\` — read / unread / archive / unarchive (ids or "all"). Own rows only.
Tagged \`safety-always\` so an emergency or safeguarding notice can be marked while the academy is
read-only or suspended; then only the child-safety notices the suspended inbox shows are
marked: "all" marks those, and a named id outside them gets the guard's own refusal.`,
  endpoint: { method: "POST", path: "/notifications/mark", tags: ["safety-always"] },
  permission: "member",
  idempotency: { op: "markNotifications" },
  audit: null,
  finish: { file: "../inbox", export: "finishMarkNotifications", caller: true },
  input: 'Idem & { ids: string[] | "all"; action: "read" | "unread" | "archive" | "unarchive"; }',
  output: "{ updated: number; }",
  typeImports: [],
  handler: { file: "../inbox", export: "markNotificationsHandler" },
  meta: { risk: "L1", app: null, sensitive: false },
});
