import { type AdminTeamRow, type StaffInviteRole, type StructureBranch } from "@academorix/api";
import {
  useAdminStructure,
  useAdminTeams,
  useCreateStaffInvite,
  useCustomRoles,
} from "@academorix/api/react";
import { roleAllowedFor, type Id } from "@academorix/domain";
import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { CreateFlow, defineCreateFlow } from "../flows";
import { fieldHelp } from "../help/registry";
import {
  inviteFailure,
  inviteKey,
  isAlreadyInvited,
  MAX_INVITE_ADDRESSES,
  parseInviteEmails,
  safeReturnTo,
} from "./invite-emails";

type Translate = ReturnType<typeof useT>;

/*
 * Staff → Invite (`/people/staff/invite`, `/people/coaches/invite`): a real `createStaffInvite`. An owner /
 * admin invites a coach or head coach (on their teams) or a front-desk member by email; the
 * invitee signs in with that address and accepts (`/invite/accept?token=…`), which gives the
 * membership, the role and their staff record. Open invites count against the plan's staff
 * logins — the server answers the plan limit, shown as the error. Writes go through
 * `useCreateStaffInvite`. Teams are picked with the TeamPicker (avatar, sport, age group).
 *
 * Backlog E18: email addresses (one or more), role and teams; the name is optional. Several
 * addresses make several invites through the same endpoint, one call each with its own
 * idempotency key (the form's key plus a hash of the address), so a retry after a partial
 * failure replays the ones that went through. The CSV import (`/people/staff/import`) is the
 * route for a long list with a name per row.
 */

interface InviteValues extends Record<string, unknown> {
  name: string;
  /** One or more addresses, as typed. */
  emails: string;
  role: string;
  teamIds: string[];
  branchId: string;
  idempotencyKey: string;
}

const ROLE_IDS: readonly Exclude<StaffInviteRole, `custom:${string}`>[] = [
  "coach",
  "head_coach",
  "front_desk",
  "branch_manager",
];
const asRole = (v: string): StaffInviteRole | undefined =>
  v.startsWith("custom:") && v.length > "custom:".length
    ? (v as StaffInviteRole)
    : ROLE_IDS.find((r) => r === v);
const coachRole = (v: string) => v === "coach" || v === "head_coach";

function inviteFlow(
  coaches: boolean,
  businessType: string,
  branches: readonly StructureBranch[],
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
      emails: "",
      name: "",
      role: "coach",
      teamIds: [],
      branchId: "",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "person",
        title: t("console.staff.invite.step"),
        fields: (teams) => [
          {
            name: "emails",
            label: t("console.staff.invite.emails"),
            kind: "textarea",
            required: true,
            description: t("console.staff.invite.emailsHint", { max: MAX_INVITE_ADDRESSES }),
          },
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
          {
            name: "branchId",
            label: t("console.staff.invite.branch"),
            kind: "select",
            description: t("console.staff.invite.branchHint"),
            options: branches.map((b) => ({ id: b.branch.scopeId, label: b.branch.name })),
            hidden: (v) => v.role !== "branch_manager",
          },
          {
            name: "name",
            label: t("console.staff.invite.nameOptional"),
            kind: "text",
            description: t("console.staff.invite.nameHint"),
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          const { emails, invalid } = parseInviteEmails(v.emails);
          if (invalid.length > 0)
            e.emails = t("console.staff.invite.emailsInvalid", { list: invalid.join(", ") });
          else if (emails.length === 0) e.emails = t("console.staff.invite.emailError");
          else if (emails.length > MAX_INVITE_ADDRESSES)
            e.emails = t("console.staff.invite.emailsTooMany", { max: MAX_INVITE_ADDRESSES });
          if (!asRole(v.role)) e.role = t("console.staff.invite.roleError");
          if (coachRole(v.role) && v.teamIds.length === 0)
            e.teamIds = t("console.staff.invite.teamsError");
          if (v.role === "branch_manager" && !v.branchId)
            e.branchId = t("console.staff.invite.branchError");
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
  const navigate = useNavigate();
  // A page that sent the person here (the business check) can ask to be returned to.
  const back = safeReturnTo(useLocation().state) ?? returnTo;
  const structure = useAdminStructure().data;
  const businessType = structure?.tenant.businessType ?? "academy";
  const branches = useMemo(
    () => structure?.organizations.flatMap((o) => o.branches) ?? [],
    [structure],
  );
  const customRoles = useCustomRoles().data;
  const flow = useMemo(
    () => inviteFlow(coaches, businessType, branches, t, customRoles ?? []),
    [coaches, businessType, branches, t, customRoles],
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
        const { emails } = parseInviteEmails(v.emails);
        const name = v.name.trim();
        const failed: { email: string; error: unknown }[] = [];
        let sent = 0;
        for (const email of emails) {
          try {
            await invite.mutateAsync({
              idempotencyKey: inviteKey(v.idempotencyKey, email),
              email,
              // One address: the optional name goes with it. Several: people set their own.
              ...(name && emails.length === 1 ? { name } : {}),
              role,
              ...(coachRole(role) ? { teamIds: v.teamIds.map((id) => id as Id<"team">) } : {}),
              ...(role === "branch_manager" ? { scopeId: v.branchId as Id<"scope"> } : {}),
            });
            sent += 1;
          } catch (e) {
            failed.push({ email, error: e });
          }
        }
        const failure = inviteFailure(
          { sent, failed },
          (reason) =>
            t("console.staff.invite.someFailed", {
              sent,
              total: emails.length,
              list: failed.map((f) => f.email).join(", "),
              reason,
            }),
          (list) =>
            t("console.staff.invite.alreadyInvited", { count: list.length, list: list.join(", ") }),
        );
        if (failure) {
          // That address already has an invite waiting: say where it is and what can be done.
          if (failed.every((f) => isAlreadyInvited(f.error)))
            notify.warning(t("console.staff.invite.alreadyInvitedTitle"), {
              action: {
                label: t("console.staff.invite.viewPending"),
                onPress: () => void navigate("/settings/users"),
              },
            });
          if (sent > 0) notify.success(t("console.staff.invite.sentMany", { count: sent }));
          // Stay in the drawer: submitting again replays the sent ones and retries the rest.
          throw failure;
        }
        notify.success(
          sent === 1
            ? t("console.staff.invite.sent")
            : t("console.staff.invite.sentMany", { count: sent }),
          sent === 1 ? { description: emails[0] } : undefined,
        );
        return { to: back ?? (coaches ? "/people/coaches" : "/people/staff") };
      }}
    />
  );
}
