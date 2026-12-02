import { defineQuery } from "../../../../../../service-kit/kit/declaration";

export const staffInvites = defineQuery({
  key: "staff_invites.get",
  doc: "`GET /iam/invites` — pending and past invites, and the plan's staff-login room.",
  endpoint: { method: "GET", path: "/iam/invites" },
  permission: { key: "iam.grants.view", scope: null },
  input: null,
  output: `{
    invites: StaffInviteWire[];
    staffLogins: { used: number; pending: number };
    canInvite: boolean;
  }`,
  typeImports: [
    { from: "../../../staff_invites/actions/invites.action", names: ["StaffInviteWire"] },
  ],
  handler: { file: "../../../staff_invites/actions/invites.action", export: "staffInvitesHandler" },
  meta: { risk: "L1", app: null, sensitive: false },
});
