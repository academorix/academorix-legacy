import { type AdminTeamRow, type StaffInviteRole } from "@academorix/api";
import { useAdminTeams, useCreateStaffInvite } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { notify } from "@/components/platform/notify";

import { CreateFlow, defineCreateFlow } from "../flows";
import { fieldHelp } from "../help/registry";

/*
 * Staff → Invite (`/staff/invite`, `/coaches/invite`): a real `createStaffInvite`. An owner /
 * admin invites a coach or head coach (on their teams) or a front-desk member by email; the
 * invitee signs in with that address and accepts (`/invite/accept?token=…`), which gives the
 * membership, the role and their staff record. Open invites count against the plan's staff
 * logins — the server answers the plan limit, shown as the error. Writes go through
 * `useCreateStaffInvite`.
 */

interface InviteValues extends Record<string, unknown> {
  name: string;
  email: string;
  role: string;
  teamIds: string[];
  idempotencyKey: string;
}

const ROLES: readonly { id: StaffInviteRole; label: string }[] = [
  { id: "coach", label: "Coach" },
  { id: "head_coach", label: "Head coach" },
  { id: "front_desk", label: "Front desk" },
];
const asRole = (v: string): StaffInviteRole | undefined => ROLES.find((r) => r.id === v)?.id;
const coachRole = (v: string) => v === "coach" || v === "head_coach";

function inviteFlow(coaches: boolean) {
  return defineCreateFlow<InviteValues, readonly AdminTeamRow[]>({
    id: coaches ? "m8.coach-invite" : "m8.staff-invite",
    // Access: `iam.grants.manage` (an invite gives a role) — `staff` has no write policy yet.
    resource: "users-access",
    tier: "drawer",
    module: coaches ? "M3" : "M8",
    title: coaches ? "Invite a coach" : "Invite a staff member",
    description: "They get an email, sign in with that address and accept the invite.",
    submitLabel: "Send invite",
    review: false,
    draft: false,
    initialValues: () => ({
      name: "",
      email: "",
      role: "coach",
      teamIds: [],
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "person",
        title: "Person",
        fields: (teams) => [
          { name: "name", label: "Full name", kind: "text", required: true },
          { name: "email", label: "Email", kind: "email", required: true },
          {
            name: "role",
            help: fieldHelp("inviteStaff", "role"),
            label: "Role",
            kind: "select",
            required: true,
            options: coaches ? ROLES.filter((r) => coachRole(r.id)) : ROLES,
          },
          {
            name: "teamIds",
            help: fieldHelp("inviteStaff", "teams"),
            label: "Teams",
            kind: "multiselect",
            description: "The teams they coach — their access is limited to these.",
            options: teams.map((t) => ({ id: t.team.id, label: t.team.name })),
            hidden: (v) => v.role !== "coach" && v.role !== "head_coach",
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = "Enter their name.";
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()))
            e.email = "Enter a valid email address.";
          if (!asRole(v.role)) e.role = "Choose a role.";
          if (coachRole(v.role) && v.teamIds.length === 0) e.teamIds = "Choose at least one team.";
          return e;
        },
      },
    ],
  });
}

const STAFF_FLOW = inviteFlow(false);
const COACH_FLOW = inviteFlow(true);

export function StaffInviteRoute({
  coaches = false,
  returnTo,
}: {
  coaches?: boolean;
  /** Where to land after sending (default: the staff / coaches list). */
  returnTo?: string;
}) {
  const teams = useAdminTeams();
  const invite = useCreateStaffInvite();
  return (
    <CreateFlow
      data={teams.data}
      flow={coaches ? COACH_FLOW : STAFF_FLOW}
      onSubmit={async (v) => {
        const role = asRole(v.role);
        if (!role) throw new Error("Choose a role.");
        const sent = await invite.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          email: v.email.trim(),
          role,
          ...(coachRole(role) ? { teamIds: v.teamIds.map((id) => id as Id<"team">) } : {}),
        });
        notify.success("Invite sent", { description: sent.email });
        return { to: returnTo ?? (coaches ? "/coaches" : "/staff") };
      }}
    />
  );
}
