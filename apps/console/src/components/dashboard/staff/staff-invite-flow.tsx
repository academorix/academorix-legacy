import { type AdminTeamRow, type StaffInviteRole } from "@academorix/api";
import {
  useAdminStructure,
  useAdminTeams,
  useCreateStaffInvite,
  useCustomRoles,
} from "@academorix/api/react";
import { roleAllowedFor, type Id } from "@academorix/domain";
import { useMemo } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { CreateFlow, defineCreateFlow } from "../flows";
import { fieldHelp } from "../help/registry";

type Translate = ReturnType<typeof useT>;

/*
 * Staff → Invite (`/people/staff/invite`, `/people/coaches/invite`): a real `createStaffInvite`. An owner /
 * admin invites a coach or head coach (on their teams) or a front-desk member by email; the
 * invitee signs in with that address and accepts (`/invite/accept?token=…`), which gives the
 * membership, the role and their staff record. Open invites count against the plan's staff
 * logins — the server answers the plan limit, shown as the error. Writes go through
 * `useCreateStaffInvite`. Teams are picked with the TeamPicker (avatar, sport, age group).
 */

interface InviteValues extends Record<string, unknown> {
  name: string;
  email: string;
  role: string;
  teamIds: string[];
  idempotencyKey: string;
}

const ROLE_IDS: readonly Exclude<StaffInviteRole, `custom:${string}`>[] = [
  "coach",
  "head_coach",
  "front_desk",
];
const asRole = (v: string): StaffInviteRole | undefined =>
  v.startsWith("custom:") && v.length > "custom:".length
    ? (v as StaffInviteRole)
    : ROLE_IDS.find((r) => r === v);
const coachRole = (v: string) => v === "coach" || v === "head_coach";

function inviteFlow(
  coaches: boolean,
  businessType: string,
  t: Translate,
  custom: readonly { id: string; name: string }[],
) {
  // The business type's roles only (row 2.49: a gym has no head coach); the server enforces it.
  const roles = ROLE_IDS.filter((id) => roleAllowedFor(businessType, id)).map((id) => ({
    id,
    label: t(`console.staff.title.${id}`),
  }));
  // The academy's own roles (ADR 0032), offered to anyone who can invite; the server checks the
  // inviter holds every permission in the role.
  const customRoles = custom.map((r) => ({ id: `custom:${r.id}`, label: r.name }));
  return defineCreateFlow<InviteValues, readonly AdminTeamRow[]>({
    id: coaches ? "m8.coach-invite" : "m8.staff-invite",
    // Access: `iam.grants.manage` (an invite gives a role) — `staff` has no write policy yet.
    resource: "users-access",
    tier: "drawer",
    module: coaches ? "M3" : "M8",
    title: coaches ? t("console.staff.invite.titleCoach") : t("console.staff.invite.titleStaff"),
    description: t("console.staff.invite.description"),
    submitLabel: t("console.staff.invite.send"),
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
        title: t("console.staff.invite.step"),
        fields: (teams) => [
          { name: "name", label: t("console.staff.invite.name"), kind: "text", required: true },
          { name: "email", label: t("console.staff.invite.email"), kind: "email", required: true },
          {
            name: "role",
            help: fieldHelp("inviteStaff", "role"),
            label: t("console.staff.invite.role"),
            kind: "select",
            required: true,
            options: coaches ? roles.filter((r) => coachRole(r.id)) : [...roles, ...customRoles],
          },
          {
            name: "teamIds",
            help: fieldHelp("inviteStaff", "teams"),
            label: t("console.staff.invite.teams"),
            kind: "multiselect",
            description: t("console.staff.invite.teamsHint"),
            options: teams.map((x) => ({ id: x.team.id, label: x.team.name })),
            teams: teams.map((x) => ({
              id: x.team.id,
              name: x.team.name,
              sportKey: x.team.sportKey,
              ageGroup: x.team.ageGroup,
            })),
            hidden: (v) => v.role !== "coach" && v.role !== "head_coach",
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.staff.invite.nameError");
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()))
            e.email = t("console.staff.invite.emailError");
          if (!asRole(v.role)) e.role = t("console.staff.invite.roleError");
          if (coachRole(v.role) && v.teamIds.length === 0)
            e.teamIds = t("console.staff.invite.teamsError");
          return e;
        },
      },
    ],
  });
}

export function StaffInviteRoute({
  coaches = false,
  returnTo,
}: {
  coaches?: boolean;
  /** Where to land after sending (default: the staff / coaches list). */
  returnTo?: string;
}) {
  const t = useT();
  const businessType = useAdminStructure().data?.tenant.businessType ?? "academy";
  const customRoles = useCustomRoles().data;
  const flow = useMemo(
    () => inviteFlow(coaches, businessType, t, customRoles ?? []),
    [coaches, businessType, t, customRoles],
  );
  const teams = useAdminTeams();
  const invite = useCreateStaffInvite();
  return (
    <CreateFlow
      data={teams.data}
      flow={flow}
      onSubmit={async (v) => {
        const role = asRole(v.role);
        if (!role) throw new Error(t("console.staff.invite.roleError"));
        const sent = await invite.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          email: v.email.trim(),
          role,
          ...(coachRole(role) ? { teamIds: v.teamIds.map((id) => id as Id<"team">) } : {}),
        });
        notify.success(t("console.staff.invite.sent"), { description: sent.email });
        return { to: returnTo ?? (coaches ? "/people/coaches" : "/people/staff") };
      }}
    />
  );
}
