import { useT } from "@/lib/i18n";
import { type AdminTeamRow, type StaffInviteRole } from "@academorix/api";
import { useAdminTeams, useCreateStaffInvite } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo } from "react";
import { notify } from "@/components/platform/notify";

import { CreateFlow, defineCreateFlow } from "../flows";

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

type Translate = ReturnType<typeof useT>;

const roles = (t: Translate): readonly { id: StaffInviteRole; label: string }[] => [
  { id: "coach", label: t("console.shell.role.coach") },
  { id: "head_coach", label: t("console.onb.staff.role.head_coach") },
  { id: "front_desk", label: t("console.shell.role.front_desk") },
];
const ROLE_IDS: readonly StaffInviteRole[] = ["coach", "head_coach", "front_desk"];
const asRole = (v: string): StaffInviteRole | undefined => ROLE_IDS.find((r) => r === v);
const coachRole = (v: string) => v === "coach" || v === "head_coach";

function inviteFlow(t: Translate, coaches: boolean) {
  const ROLES = roles(t);
  return defineCreateFlow<InviteValues, readonly AdminTeamRow[]>({
    id: coaches ? "m8.coach-invite" : "m8.staff-invite",
    // Access: `iam.grants.manage` (an invite gives a role) — `staff` has no write policy yet.
    resource: "users-access",
    tier: "drawer",
    module: coaches ? "M3" : "M8",
    title: coaches
      ? t("console.staff.staffInviteFlow.titleCoach")
      : t("console.staff.staffInviteFlow.titleStaff"),
    description: t("console.staff.staffInviteFlow.theyGetAnEmailSign"),
    submitLabel: t("console.staff.staffInviteFlow.submit"),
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
        title: t("console.finance.payroll.profiles.col.person"),
        fields: (teams) => [
          {
            name: "name",
            label: t("mobile.forms.pickup.name.label"),
            kind: "text",
            required: true,
          },
          { name: "email", label: t("console.onb.channel.email"), kind: "email", required: true },
          {
            name: "role",
            label: t("console.onb.staff.role"),
            kind: "select",
            required: true,
            options: coaches ? ROLES.filter((r) => coachRole(r.id)) : ROLES,
          },
          {
            name: "teamIds",
            label: t("console.analytics.coach.teams"),
            kind: "multiselect",
            description: t("console.staff.staffInviteFlow.theTeamsTheyCoachTheir"),
            options: teams.map((x) => ({ id: x.team.id, label: x.team.name })),
            hidden: (v) => v.role !== "coach" && v.role !== "head_coach",
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.staff.staffInviteFlow.enterName");
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()))
            e.email = t("console.staff.staffInviteFlow.validEmail");
          if (!asRole(v.role)) e.role = t("console.staff.staffInviteFlow.chooseRole");
          if (coachRole(v.role) && v.teamIds.length === 0)
            e.teamIds = t("console.staff.staffInviteFlow.chooseTeam");
          return e;
        },
      },
    ],
  });
}

export function StaffInviteRoute({ coaches = false }: { coaches?: boolean }) {
  const t = useT();
  const flow = useMemo(() => inviteFlow(t, coaches), [t, coaches]);
  const teams = useAdminTeams();
  const invite = useCreateStaffInvite();
  return (
    <CreateFlow
      data={teams.data}
      flow={flow}
      onSubmit={async (v) => {
        const role = asRole(v.role);
        if (!role) throw new Error(t("console.staff.staffInviteFlow.chooseRole"));
        const sent = await invite.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          email: v.email.trim(),
          role,
          ...(coachRole(role) ? { teamIds: v.teamIds.map((id) => id as Id<"team">) } : {}),
        });
        notify.success(t("console.staff.staffInviteFlow.sent"), { description: sent.email });
        return { to: coaches ? "/coaches" : "/staff" };
      }}
    />
  );
}
