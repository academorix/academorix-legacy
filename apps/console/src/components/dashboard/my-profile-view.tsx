import { EmptyState } from "@/components/platform/empty-state";
import { useMyTeams } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { Link } from "react-router";

import { useIsTeamScoped } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { PageShell } from "./layout";
import { RoleAvatar } from "./role-avatar";
import { Panel, RowsSkeleton } from "./ui";

/*
 * "My profile" (/me) — the signed-in person's own details, open to every console role.
 * Coaches have no Settings; this is their one personal page. Language, digits and theme
 * live in the account menu (top right).
 */

function MyTeams() {
  const t = useT();
  const teams = useMyTeams();
  if (teams.isPending)
    return <RowsSkeleton label={t("console.common.loading.yourTeams")} rows={3} />;
  if (teams.isError || !teams.data?.length)
    return (
      <EmptyState
        title={t("mobile.coach.roster.emptyTitle")}
        why={t("console.myProfile.anAdminAssignsCoachesTo")}
      />
    );
  return (
    <ul className="divide-y divide-separator">
      {teams.data.map((tm) => (
        <li key={tm.team.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block truncate font-medium">{tm.team.name}</span>
            <span className="type-small block text-muted">
              {t("console.myProfile.teamLine", {
                branch: tm.branchName,
                role:
                  tm.role === "head_coach"
                    ? t("console.labels.staffTitle.head_coach")
                    : t("console.labels.staffTitle.assistant_coach"),
                athletes: t("console.myProfile.athletesCount", { count: tm.athleteCount }),
              })}
            </span>
          </span>
          <Link
            className="type-small shrink-0 font-semibold underline-offset-4 hover:underline"
            to="/teams"
          >
            {t("console.athletes.rosters.roster")}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MyProfileView() {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const coach = useIsTeamScoped();
  if (!me) return null;
  const role = me.consoleRole ? fromDomainRole(me.consoleRole) : null;
  return (
    <PageShell
      description={t("console.myProfile.yourOwnDetailsInThis")}
      title={t("console.shell.myProfile")}
      variant="document"
    >
      <div className="space-y-6">
        <Panel title={t("mobile.cases.detail.you")}>
          <div className="flex items-center gap-4">
            <RoleAvatar
              className="size-14"
              name={fullName(me.user)}
              role={avatarRoleFor(me.consoleRole ?? "viewer")}
            />
            <dl className="grid min-w-0 gap-1 text-sm">
              <dt className="sr-only">{t("console.onb.staff.name")}</dt>
              <dd className="truncate text-base font-semibold">{fullName(me.user)}</dd>
              <dt className="sr-only">{t("console.onb.channel.email")}</dt>
              <dd className="truncate text-muted">{me.user.email}</dd>
              <dt className="sr-only">{t("console.onb.staff.role")}</dt>
              <dd className="text-muted">
                {role ? ACADEMORIX_ROLES[role].label : "Staff"}
                {role ? ` — ${ACADEMORIX_ROLES[role].description}` : ""}
              </dd>
            </dl>
          </div>
        </Panel>
        {coach || me.personas.includes("coach") ? (
          <Panel
            description={t("console.myProfile.whatYouSeeInThe")}
            title={t("console.myProfile.myTeams")}
          >
            <MyTeams />
          </Panel>
        ) : null}
        <Panel
          action={
            <Link
              className="type-small shrink-0 font-semibold underline-offset-4 hover:underline"
              to="/me/security"
            >
              {t("auth.security.link")}
            </Link>
          }
          description={t("auth.security.subtitle")}
          title={t("auth.security.title")}
        >
          <p className="type-small text-muted">{t("auth.security.passkeysBody")}</p>
        </Panel>
        <p className="type-small text-muted">
          Language, number style and theme are in the account menu (top right). To change your name
          or email, ask an academy admin.
        </p>
      </div>
    </PageShell>
  );
}
